/* Finding and reading a theme in the canonical format.
 *
 * Everything here assumes the theme is hostile. A malformed theme must produce
 * a widget that looks wrong, never an exception that reaches the Shell - a
 * crash here takes the user's whole session with it.
 */

import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Rsvg from 'gi://Rsvg';
import Cairo from 'cairo';

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');

export const FORMAT = 'platter-theme/0';

const RASTER_CACHE_ROOT = GLib.build_filenamev([GLib.get_user_cache_dir(), 'platter', 'raster']);
const MASK_CACHE_ROOT = GLib.build_filenamev([GLib.get_user_cache_dir(), 'platter', 'masked']);

/* How many cut covers to keep. Every distinct cover, mask and size is its own
 * small PNG, so this is a few megabytes at the sizes themes actually use. */
const MASK_CACHE_KEEP = 200;

const LAYER_TYPES = new Set(['image', 'artwork', 'text', 'rating', 'button', 'seekbar']);

/* The bundled themes ship compiled into themes.gresource. A checkout has no
 * such file, and there they are read from the themes folder instead. */
const RESOURCE_FILE = 'themes.gresource';
const RESOURCE_THEMES = 'resource:///io/github/sandbranch/platter/themes';

/* Theme locations are URIs: file:// for themes on disk, resource:// for the
 * bundled ones. A plain path is taken as a file. */
function fileOf(location) {
    return location.includes('://')
        ? Gio.File.new_for_uri(location) : Gio.File.new_for_path(location);
}

let bundled = null;

/** Register the bundled themes, once. False in a checkout, which has none. */
export function registerBundled(extensionPath) {
    const file = GLib.build_filenamev([extensionPath, RESOURCE_FILE]);
    if (!bundled && GLib.file_test(file, GLib.FileTest.EXISTS)) {
        bundled = Gio.Resource.load(file);
        bundled._register();
    }
    return bundled !== null;
}

export function unregisterBundled() {
    bundled?._unregister();
    bundled = null;
}

/**
 * Where themes are looked for, nearest first, as URIs: the extra directory,
 * ~/.local/share/platter/themes, the same under each system data directory
 * (/usr/share/platter/themes is where a themes package installs), then the
 * bundled themes.
 */
export function searchPaths(extensionPath, extraPath, bundled) {
    const paths = [];
    if (extraPath)
        paths.push(fileOf(extraPath).get_uri());
    for (const dir of [GLib.get_user_data_dir(), ...GLib.get_system_data_dirs()]) {
        paths.push(Gio.File.new_for_path(
            GLib.build_filenamev([dir, 'platter', 'themes'])).get_uri());
    }
    paths.push(bundled ? RESOURCE_THEMES
        : Gio.File.new_for_path(GLib.build_filenamev([extensionPath, 'themes'])).get_uri());
    return paths;
}

export async function listThemes(paths) {
    const found = new Map();  // id -> {id, name, uri}
    for (const base of paths) {
        let enumerator;
        try {
            enumerator = fileOf(base).enumerate_children('standard::name',
                Gio.FileQueryInfoFlags.NONE, null);
        } catch (e) {
            continue;  // a search path that does not exist is normal
        }
        let info;
        while ((info = enumerator.next_file(null))) {
            const id = info.get_name();
            if (found.has(id))
                continue;  // nearer path already won
            const uri = fileOf(base).get_child(id).get_uri();
            const theme = await load(uri);
            if (theme)
                found.set(id, {id, name: theme.name || id, uri, fonts: fontNames(theme)});
        }
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/* Sans is fontconfig's name for the default font, not a font to go and get. */
function fontNames(theme) {
    return [...new Set(theme.layers.map(layer => layer.font?.family))]
        .filter(name => typeof name === 'string' && name !== 'Sans');
}

export function find(id, paths) {
    for (const base of paths) {
        const dir = fileOf(base).get_child(id);
        if (dir.get_child('theme.json').query_exists(null))
            return dir.get_uri();
    }
    return null;
}

/** Read a theme directory, or null with a logged reason. */
export async function load(location) {
    const uri = fileOf(location).get_uri();
    let text;
    try {
        const [bytes] = await fileOf(uri).get_child('theme.json').load_contents_async(null);
        text = new TextDecoder().decode(bytes);
    } catch (e) {
        return null;
    }

    let theme;
    try {
        theme = JSON.parse(text);
    } catch (e) {
        log(`Platter: ${uri}/theme.json is not valid JSON: ${e.message}`);
        return null;
    }

    if (theme.format !== FORMAT) {
        log(`Platter: ${uri} declares format ${theme.format}, expected ${FORMAT}`);
        return null;
    }
    const width = theme.canvas?.width, height = theme.canvas?.height;
    if (!(width > 0 && height > 0)) {
        log(`Platter: ${uri} has no usable canvas`);
        return null;
    }
    if (!Array.isArray(theme.layers)) {
        log(`Platter: ${uri} has no layers`);
        return null;
    }

    // Drop layers we cannot draw rather than refusing the whole theme: a theme
    // missing one element is still worth looking at.
    theme.layers = theme.layers.filter(layer => {
        if (!LAYER_TYPES.has(layer?.type)) {
            log(`Platter: ${uri} has an unknown layer type ${layer?.type}, skipped`);
            return false;
        }
        return Number.isFinite(layer.x) && Number.isFinite(layer.y);
    });
    theme.uri = uri;
    return theme;
}

/** A file in a theme, or null if it is not there. */
export function themeFile(theme, name) {
    if (!name)
        return null;
    const file = fileOf(theme.uri).resolve_relative_path(name);
    return file.query_exists(null) ? file : null;
}

/* A cache entry is named after what it was made from, including the source's
 * size and, for files on disk, its modification time: a changed source gets a
 * new name, so an existing entry is always current. Resources have no
 * modification time, but a new release of a bundled asset changes its size
 * in all but freak cases. */
function cacheKey(file, ...parts) {
    const info = file.query_info('standard::size,time::modified,time::modified-usec',
        Gio.FileQueryInfoFlags.NONE, null);
    const stamp = info.get_modification_date_time()?.to_unix_usec() ?? 0;
    return GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256,
        [file.get_uri(), info.get_size(), stamp, ...parts].join('|'), -1).slice(0, 32);
}

/* scale is a Clutter actor transform by default: the widget is drawn at its
 * native size and the result stretched, so a scaled theme is a resampled
 * bitmap, twice for raster assets, since background-size: contain already
 * resampled once. This renders each asset at the size it will be shown at
 * instead: SVGs through Rsvg and cairo at the target pixel size, PNGs
 * resampled once. Returns a URI, or null if the theme has no such file. */
export function assetAtScale(theme, name, scale) {
    const file = themeFile(theme, name);
    if (!file)
        return null;
    if (!scale || Math.abs(scale - 1) < 0.01)
        return file.get_uri();

    let cachePath;
    try {
        cachePath = GLib.build_filenamev([RASTER_CACHE_ROOT, `${cacheKey(file, scale)}.png`]);
        if (GLib.file_test(cachePath, GLib.FileTest.EXISTS))
            return Gio.File.new_for_path(cachePath).get_uri();
        GLib.mkdir_with_parents(RASTER_CACHE_ROOT, 0o755);
        if (name.toLowerCase().endsWith('.svg'))
            rasterizeSvg(file, cachePath, scale);
        else
            rasterizeRaster(file, cachePath, scale);
        return Gio.File.new_for_path(cachePath).get_uri();
    } catch (e) {
        logError(e, `Platter: could not rasterize ${file.get_uri()} at ${scale}x`);
        return file.get_uri();   // native size beats no image at all
    }
}

function rasterizeSvg(file, outPath, scale) {
    const handle = Rsvg.Handle.new_from_gfile_sync(file, Rsvg.HandleFlags.FLAGS_NONE, null);
    const [ok, width, height] = handle.get_intrinsic_size_in_pixels();
    if (!ok)
        throw new Error('the SVG gives no size in pixels');
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, w, h);
    handle.render_document(new Cairo.Context(surface),
        new Rsvg.Rectangle({x: 0, y: 0, width: w, height: h}));
    surface.writeToPNG(outPath);
}

function readPixbuf(file) {
    return GdkPixbuf.Pixbuf.new_from_stream(file.read(null), null);
}

function rasterizeRaster(file, outPath, scale) {
    const pixbuf = readPixbuf(file);
    const w = Math.max(1, Math.round(pixbuf.get_width() * scale));
    const h = Math.max(1, Math.round(pixbuf.get_height() * scale));
    pixbuf.scale_simple(w, h, GdkPixbuf.InterpType.HYPER).savev(outPath, 'png', [], []);
}

/* mask= is CoverGloobus 1.7's one non-negotiable effect: image.py paints the
 * image, then paints the mask over it with cairo's DEST_IN, so the mask's
 * alpha channel becomes the image's - which is how Bulles gets a round cover
 * out of a square one. St has no equivalent, and border-radius only covers the
 * masks that happen to be circles, so the composite happens here with
 * GdkPixbuf and lands in the cache as an ordinary PNG the widget can hand to
 * background-image like any other asset.
 *
 * Album art changes with the track, so unlike assetAtScale this cache grows
 * with what the user listens to, and prune() keeps a lid on it. */
export function masked(theme, imageUri, maskName, width, height) {
    const mask = themeFile(theme, maskName);
    if (!imageUri || !mask || !(width >= 1) || !(height >= 1))
        return imageUri;

    const w = Math.round(width);
    const h = Math.round(height);
    const image = fileOf(imageUri);
    try {
        const key = cacheKey(image, cacheKey(mask), `${w}x${h}`);
        const cachePath = GLib.build_filenamev([MASK_CACHE_ROOT, `${key}.png`]);
        if (!GLib.file_test(cachePath, GLib.FileTest.EXISTS)) {
            GLib.mkdir_with_parents(MASK_CACHE_ROOT, 0o755);
            cutOut(image, mask, w, h, cachePath);
            prune(MASK_CACHE_ROOT, MASK_CACHE_KEEP);
        }
        return Gio.File.new_for_path(cachePath).get_uri();
    } catch (e) {
        logError(e, `Platter: could not cut ${imageUri} to ${maskName}`);
        return imageUri;   // a square cover beats no cover at all
    }
}

function cutOut(imageFile, maskFile, w, h, outPath) {
    // add_alpha copies whether or not there is an alpha channel already, which
    // is what makes get_pixels() safe to write into below.
    const image = fill(readPixbuf(imageFile), w, h).add_alpha(false, 0, 0, 0);
    const mask = readPixbuf(maskFile).scale_simple(w, h, GdkPixbuf.InterpType.HYPER)
        .add_alpha(false, 0, 0, 0);

    const pixels = image.get_pixels();
    const cut = mask.get_pixels();
    const imageStride = image.get_rowstride();
    const maskStride = mask.get_rowstride();
    for (let y = 0; y < h; y++) {
        const imageRow = y * imageStride;
        const maskRow = y * maskStride;
        for (let x = 0; x < w; x++) {
            const at = imageRow + x * 4 + 3;
            pixels[at] = Math.round(pixels[at] * cut[maskRow + x * 4 + 3] / 255);
        }
    }

    GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(pixels), GdkPixbuf.Colorspace.RGB,
        true, 8, w, h, imageStride).savev(outPath, 'png', [], []);
}

/* The widget draws art with background-size: cover, so the cut has to see the
 * same pixels the uncut cover would have shown: scaled to fill the box, then
 * cropped to it. (1.7 stretched instead. Covers are square and so are the
 * boxes that hold them, so the two agree on everything the corpus contains.) */
function fill(pixbuf, w, h) {
    const scale = Math.max(w / pixbuf.get_width(), h / pixbuf.get_height());
    const full = pixbuf.scale_simple(Math.max(w, Math.round(pixbuf.get_width() * scale)),
        Math.max(h, Math.round(pixbuf.get_height() * scale)), GdkPixbuf.InterpType.HYPER);
    if (full.get_width() === w && full.get_height() === h)
        return full;
    return full.new_subpixbuf(Math.floor((full.get_width() - w) / 2),
        Math.floor((full.get_height() - h) / 2), w, h).copy();
}

/* Oldest first, until only keep are left. */
function prune(dir, keep) {
    try {
        const enumerator = Gio.File.new_for_path(dir).enumerate_children(
            'standard::name,time::modified', Gio.FileQueryInfoFlags.NONE, null);
        const files = [];
        let info;
        while ((info = enumerator.next_file(null)))
            files.push([info.get_modification_date_time(), info.get_name()]);
        if (files.length <= keep)
            return;
        files.sort((a, b) => a[0].compare(b[0]));
        for (const [, name] of files.slice(0, files.length - keep))
            Gio.File.new_for_path(GLib.build_filenamev([dir, name])).delete(null);
    } catch (e) {
        // A cache that will not tidy itself is not worth a word to the user.
    }
}
