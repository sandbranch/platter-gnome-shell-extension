/* Drawing a theme as St actors.
 *
 * A theme is absolutely positioned pixel layers, which could be painted onto
 * one cairo surface (as tools/preview.py does) or built as a tree of St
 * actors. This builds actors: St.Button gives the hover and press states that
 * themes declare, along with input handling, and an exception while building
 * an actor happens once, where one in a cairo repaint handler would happen on
 * every frame.
 *
 * St covers round with CSS border-radius on the background image, and
 * Theme.masked cuts mask into the pixels before St sees them. reflect has no
 * St equivalent and is not drawn; if it is ever needed, those layers alone can
 * become St.DrawingArea children without the rest of this file changing.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Fonts from './fonts.js';
import * as Lyrics from './lyrics.js';
import * as Theme from './theme.js';

/* Lines of lyrics shown at once, the current one in the middle. */
const LYRICS_LINES = 7;
const LYRICS_WIDTH = 360;
const LYRICS_GAP = 8;

function cssColour(hex) {
    if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{8}$/.test(hex))
        return 'rgba(255,255,255,1)';
    const [r, g, b, a] = [1, 3, 5, 7].map(i => parseInt(hex.slice(i, i + 2), 16));
    return `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
}

function fontStyle(font, scale) {
    if (!font)
        return '';
    const parts = [];
    if (font.family)
        // One quoted string: St drops a list of separately quoted names.
        parts.push(`font-family: "${Fonts.candidates(font.family).join(', ')}";`);
    if (font.size)
        parts.push(`font-size: ${font.size * scale}pt;`);
    if (font.weight === 'bold')
        parts.push('font-weight: bold;');
    if (font.style && font.style !== 'normal')
        parts.push('font-style: italic;');
    return parts.join(' ');
}

function backgroundStyle(uri) {
    return uri ? `background-image: url("${uri}"); background-size: contain;` : '';
}

/* round= is how a theme makes a square cover circular (Monocle sets 73 on a
 * 146px cover to fill its lens). St applies border-radius to the background
 * image, so this one declaration is all it takes. */
function roundStyle(radius) {
    return radius ? `border-radius: ${radius}px;` : '';
}

/* format= puts several fields in one text layer, "%artist - %title", which
 * coverz skins do and a single bind cannot. Unknown %names are left as
 * written, and a line whose every field is empty is empty, so a stopped
 * player shows nothing rather than a stray " - ". A format naming no field
 * at all is a fixed caption ("now playing") and is shown as written. coverz
 * spells the track number %number. */
const FORMAT_FIELDS = new Set(['title', 'artist', 'album', 'genre', 'track',
    'year', 'length', 'position', 'player']);

function fillFormat(format, track) {
    let named = false, filled = false;
    const text = format.replace(/%(\w+)/g, (whole, name) => {
        const field = name === 'number' ? 'track' : name;
        if (!FORMAT_FIELDS.has(field))
            return whole;
        const value = track[field] ?? '';
        named = true;
        filled ||= value !== '';
        return value;
    });
    return filled || !named ? text : '';
}

export const PlatterWidget = GObject.registerClass({
    Signals: {
        'action': {param_types: [GObject.TYPE_STRING]},
        // A seekbar was clicked or dragged to this fraction of the track.
        'seek': {param_types: [GObject.TYPE_DOUBLE]},
    },
}, class PlatterWidget extends St.Widget {
    constructor(theme, scale = 1) {
        super({
            layout_manager: new Clutter.FixedLayout(),
            width: theme.canvas.width * scale,
            height: theme.canvas.height * scale,
            reactive: true,
            style_class: 'platter-widget',
        });
        this._theme = theme;
        this._scale = scale;
        this._texts = [];
        this._artwork = [];
        this._seekbars = [];
        this._buttons = [];
        this._playing = false;
        this._lyrics = null;

        for (const layer of theme.layers) {
            try {
                this._build(layer);
            } catch (e) {
                logError(e, `Platter: could not build a ${layer.type} layer`);
            }
        }
    }

    _place(actor, layer) {
        actor.set_position(layer.x * this._scale, layer.y * this._scale);
        if (layer.width)
            actor.set_width(layer.width * this._scale);
        if (layer.height)
            actor.set_height(layer.height * this._scale);
        actor._visibleWhen = layer.visible || 'always';
        // rotate= is degrees clockwise about the layer's centre, as coverz
        // turned a cover to lie on a tilted record or under a taped frame.
        if (layer.rotate) {
            actor.set_pivot_point(0.5, 0.5);
            actor.rotation_angle_z = layer.rotate;
        }
        this.add_child(actor);
        return actor;
    }

    _build(layer) {
        switch (layer.type) {
        case 'image': {
            let uri = Theme.assetAtScale(this._theme, layer.src, this._scale);
            if (layer.mask)
                uri = Theme.masked(this._theme, uri, layer.mask,
                    layer.width * this._scale, layer.height * this._scale);
            const bin = new St.Bin({
                style: `${backgroundStyle(uri)} ${roundStyle((layer.round || 0) * this._scale)}`,
            });
            if (typeof layer.opacity === 'number')
                bin.opacity = Math.round(layer.opacity * 255);
            this._place(bin, layer);
            break;
        }
        case 'artwork': {
            const bin = new St.Bin({
                style_class: 'platter-artwork',
                style: roundStyle((layer.round || 0) * this._scale),
            });
            bin._round = (layer.round || 0) * this._scale;
            bin._mask = layer.mask || null;
            bin._cutSize = [layer.width * this._scale, layer.height * this._scale];
            this._place(bin, layer);
            this._artwork.push(bin);
            break;
        }
        case 'text': {
            const shadow = layer.shadow
                ? `text-shadow: ${(layer.shadow.dx || 0) * this._scale}px ` +
                    `${(layer.shadow.dy || 0) * this._scale}px 0px ${cssColour(layer.shadow.color)};`
                : '';
            const label = new St.Label({
                style: `${fontStyle(layer.font, this._scale)} color: ${cssColour(layer.color)}; ${shadow}`,
            });
            label.clutter_text.set_line_wrap(!!layer.wrap);
            label.clutter_text.set_ellipsize(layer.overflow?.mode?.startsWith('ellipsize')
                ? Pango.EllipsizeMode.END : Pango.EllipsizeMode.NONE);
            if (layer.align)
                label.clutter_text.set_x_align({
                    left: Clutter.ActorAlign.START,
                    center: Clutter.ActorAlign.CENTER,
                    right: Clutter.ActorAlign.END,
                }[layer.align] ?? Clutter.ActorAlign.START);
            label.set_x_align(Clutter.ActorAlign.FILL);
            this._place(label, layer);
            label._bind = layer.bind;
            label._format = typeof layer.format === 'string' ? layer.format : null;
            label._maxchars = layer.overflow?.maxchars ?? 0;
            this._texts.push(label);
            break;
        }
        case 'seekbar':
            this._buildSeekbar(layer);
            break;
        case 'button': {
            const states = layer.states || {};
            const button = new St.Button({
                style: backgroundStyle(Theme.assetAtScale(this._theme,
                    states.default?.normal, this._scale)),
                reactive: true, can_focus: true, track_hover: true,
            });
            button._states = states;
            button._action = layer.action;
            button.connect('notify::hover', () => this._paintButton(button));
            button.connect('notify::pressed', () => this._paintButton(button));
            button.connect('clicked', () => this.emit('action', layer.action));
            this._place(button, layer);
            this._buttons.push(button);
            break;
        }
        case 'rating': {
            // width/height/spacing are per-star, not the group's own box, so
            // this bypasses _place() rather than have it squash the row to
            // one star's width.
            const box = new Clutter.BoxLayout({
                orientation: layer.direction === 'vertical'
                    ? Clutter.Orientation.VERTICAL : Clutter.Orientation.HORIZONTAL,
                spacing: Math.round((layer.spacing || 0) * this._scale),
            });
            const group = new St.Widget({layout_manager: box, style_class: 'platter-rating'});
            group.set_position(layer.x * this._scale, layer.y * this._scale);
            group._visibleWhen = layer.visible || 'always';
            this.add_child(group);

            const stars = [];
            for (let i = 0; i < 5; i++) {
                const star = new St.Bin({
                    width: layer.width * this._scale, height: layer.height * this._scale,
                });
                group.add_child(star);
                stars.push(star);
            }
            this._rating = {
                stars,
                full: Theme.assetAtScale(this._theme, layer.star, this._scale),
                empty: Theme.assetAtScale(this._theme, layer.empty, this._scale),
            };
            break;
        }
        }
    }

    /* A seekbar, drawn and clicked the way CoverGloobus 1.7's seekbar.py
     * does it, since that is what every theme's offsets were tuned against.
     * Horizontal fills from the left and vertical from the bottom; the thumb
     * travels the bar inset by its own size and the slice offsets, which can
     * be negative and push it outside the bar. 1.7 binds every seekbar,
     * either way up, to the track's position: none is ever volume. */
    _buildSeekbar(layer) {
        const k = this._scale;
        const w = layer.width * k, h = layer.height * k;
        const vertical = (layer.orientation ??
            (layer.width > layer.height ? 'horizontal' : 'vertical')) === 'vertical';

        const group = new St.Widget({layout_manager: new Clutter.FixedLayout()});
        const back = new St.Bin({
            style: backgroundStyle(Theme.assetAtScale(this._theme, layer.back, k)),
            width: w, height: h,
        });
        group.add_child(back);

        // The fill keeps the bar's full size and is clipped, so it is revealed
        // rather than squashed as the track plays.
        const clip = new St.Widget({
            layout_manager: new Clutter.FixedLayout(),
            width: vertical ? w : 0, height: vertical ? 0 : h,
            clip_to_allocation: true,
        });
        const fill = new St.Bin({
            style: backgroundStyle(Theme.assetAtScale(this._theme, layer.fill, k)),
            width: w, height: h,
        });
        clip.add_child(fill);
        group.add_child(clip);

        let thumb = null;
        const t = layer.thumb;
        const slice = {top: 0, right: 0, bottom: 0, left: 0, ...t?.slice};
        for (const side in slice)
            slice[side] = (slice[side] || 0) * k;
        if (t?.src) {
            thumb = new St.Bin({
                style: backgroundStyle(Theme.assetAtScale(this._theme, t.src, k)),
                width: (t.width || 0) * k, height: (t.height || 0) * k,
            });
            group.add_child(thumb);
        }

        // Many bars are one or two pixels thick, which nobody can hit, so the
        // area that takes clicks covers the bar and the thumb's travel and is
        // at least this thick across the bar.
        const GRIP = 12 * Math.max(1, k);
        const tw = thumb?.width ?? 0, th = thumb?.height ?? 0;
        let x0 = Math.min(0, slice.left), y0 = Math.min(0, slice.top);
        let x1 = vertical ? Math.max(w, slice.left + tw) : Math.max(w, w - slice.right);
        let y1 = vertical ? Math.max(h, h - slice.bottom) : Math.max(h, slice.top + th);
        if (vertical && x1 - x0 < GRIP) {
            const mid = (x0 + x1) / 2;
            [x0, x1] = [mid - GRIP / 2, mid + GRIP / 2];
        } else if (!vertical && y1 - y0 < GRIP) {
            const mid = (y0 + y1) / 2;
            [y0, y1] = [mid - GRIP / 2, mid + GRIP / 2];
        }
        const hit = new St.Widget({
            reactive: true, track_hover: true,
            x: x0, y: y0, width: x1 - x0, height: y1 - y0,
        });
        group.add_child(hit);

        // At native size the group is the bar; thumb and hit area hang off it
        // where their offsets put them, as 1.7 drew them.
        this._place(group, {...layer, width: 0, height: 0});
        group.set_size(w, h);

        const bar = {vertical, w, h, clip, thumb, slice, value: 0, dragging: false};
        this._seekbars.push(bar);

        // Where along the bar a pointer is, as a fraction: 1.7 measures from
        // the left, or up from the bottom.
        const fractionAt = event => {
            const [sx, sy] = event.get_coords();
            const [ok, lx, ly] = hit.transform_stage_point(sx, sy);
            if (!ok)
                return null;
            const f = vertical ? (h - (ly + y0)) / h : (lx + x0) / w;
            return Math.min(1, Math.max(0, f));
        };
        let grab = null;
        hit.connect('button-press-event', (actor, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            const f = fractionAt(event);
            if (f === null)
                return Clutter.EVENT_PROPAGATE;
            bar.dragging = true;
            grab = global.stage.grab(hit);
            this._showSeek(bar, f);
            return Clutter.EVENT_STOP;
        });
        hit.connect('motion-event', (actor, event) => {
            if (!bar.dragging)
                return Clutter.EVENT_PROPAGATE;
            const f = fractionAt(event);
            if (f !== null)
                this._showSeek(bar, f);
            return Clutter.EVENT_STOP;
        });
        hit.connect('button-release-event', (actor, event) => {
            if (!bar.dragging)
                return Clutter.EVENT_PROPAGATE;
            grab?.dismiss();
            grab = null;
            bar.dragging = false;
            const f = fractionAt(event) ?? bar.value;
            this._showSeek(bar, f);
            this.emit('seek', f);
            return Clutter.EVENT_STOP;
        });
        hit.connect('destroy', () => {
            grab?.dismiss();
            grab = null;
        });
        this._showSeek(bar, 0);
    }

    _showSeek(bar, fraction) {
        const {vertical, w, h, clip, thumb, slice} = bar;
        bar.value = fraction;
        if (vertical) {
            const fh = Math.round(h * fraction);
            clip.set_position(0, h - fh);
            clip.set_height(fh);
            clip.get_first_child().set_position(0, -(h - fh));
        } else {
            clip.set_width(Math.round(w * fraction));
        }
        if (!thumb)
            return;
        if (vertical) {
            const travel = h - thumb.height - slice.bottom - slice.top;
            thumb.set_position(slice.left, Math.round(slice.top + travel - fraction * travel));
        } else {
            const travel = w - slice.right - thumb.width - slice.left;
            thumb.set_position(Math.round(slice.left + fraction * travel), slice.top);
        }
    }

    _paintButton(button) {
        const def = button._states.default || {};
        // A theme's "playing" state overrides "default" field by field. Many
        // ported themes declare it as {normal: null, ...}, meaning no distinct
        // look while playing, so a missing field falls back to the default.
        const playing = button._action === 'play_pause' && this._playing
            ? button._states.playing : null;
        const pick = field => (playing && playing[field]) || def[field];
        const name = (button.pressed && pick('pressed')) ? pick('pressed')
            : (button.hover && pick('hover')) ? pick('hover') : pick('normal');
        button.set_style(backgroundStyle(Theme.assetAtScale(this._theme, name, this._scale)));
    }

    /* The cover cut to an artwork layer's mask, or null to draw it uncut: a
     * cover Platter cannot reach as a file (a player that hands out an http
     * URL) or a cut that failed. Called when the track changes, not on every
     * position tick, and the cut itself only happens when Theme.masked has
     * nothing fresh cached: asking again for each track is what keeps a player
     * that rewrites one cover file for every track from showing the cut it
     * made for the last one. */
    _cutToMask(bin, artUrl) {
        const uri = artUrl.startsWith('/')
            ? Gio.File.new_for_path(artUrl).get_uri() : artUrl;
        if (!uri.startsWith('file://'))
            return null;   // not a local file, so there is nothing to cut

        const [w, h] = bin._cutSize;
        const cut = Theme.masked(this._theme, uri, bin._mask, w, h);
        return cut === uri ? null : cut;
    }

    /** Show these lyrics beside the widget, or `message` if there are none. */
    showLyrics(lines, message) {
        this.hideLyrics();
        const panel = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'platter-lyrics',
            width: LYRICS_WIDTH,
        });
        const labels = [];
        for (let i = 0; i < (lines.length ? LYRICS_LINES : 1); i++) {
            const label = new St.Label({style_class: 'platter-lyrics-line', text: message});
            label.clutter_text.set_line_wrap(true);
            panel.add_child(label);
            labels.push(label);
        }
        this._lyrics = {panel, labels, lines};
        this.add_child(panel);
    }

    hideLyrics() {
        this._lyrics?.panel.destroy();
        this._lyrics = null;
    }

    /** Put the lyrics under the widget, or over it where the monitor ends. */
    placeLyrics(monitor) {
        if (!this._lyrics)
            return;
        const {panel} = this._lyrics;
        const [, height] = panel.get_preferred_height(LYRICS_WIDTH);
        const below = this.y + this.height + LYRICS_GAP + height <= monitor.y + monitor.height;
        const centered = this.x + (this.width - LYRICS_WIDTH) / 2;
        const x = Math.max(monitor.x, Math.min(centered, monitor.x + monitor.width - LYRICS_WIDTH));
        panel.set_position(Math.round(x - this.x),
            Math.round(below ? this.height + LYRICS_GAP : -height - LYRICS_GAP));
    }

    _followLyrics(track, progress) {
        const {labels, lines} = this._lyrics;
        if (!lines.length)
            return;
        const current = Lyrics.currentLine(lines, track.positionUs, progress);
        const middle = Math.floor(labels.length / 2);
        labels.forEach((label, i) => {
            label.set_text(lines[current + i - middle]?.text ?? '');
            label.set_style_pseudo_class(i === middle ? 'selected' : '');
        });
    }

    /** Point the widget at a track. Called on every MPRIS change, which
     * while playing means every second, for the position. */
    update(track, progress) {
        const wasPlaying = this._playing;
        this._playing = track.status === 'Playing';

        for (const actor of this.get_children()) {
            const when = actor._visibleWhen ?? 'always';
            actor.visible = when === 'always' ||
                (when === 'playing' && this._playing) ||
                (when === 'stopped' && !this._playing);
        }

        for (const label of this._texts) {
            let value = label._format ? fillFormat(label._format, track)
                : track[label._bind] ?? '';
            if (label._maxchars && value.length > label._maxchars)
                value = `${value.slice(0, label._maxchars)}…`;
            label.set_text(value);
        }

        // The cover only changes with the track, so the cut (a checksum and
        // several stats even when cached) and the restyle wait for that. The
        // key is the track as well as the URL, since some players rewrite one
        // cover file for every track.
        const artKey = [track.artUrl, track.title, track.artist, track.album].join('\n');
        for (const bin of this._artwork) {
            if (bin._artKey === artKey)
                continue;
            bin._artKey = artKey;
            const cut = bin._mask && track.artUrl ? this._cutToMask(bin, track.artUrl) : null;
            const art = cut ? backgroundStyle(cut)
                : track.artUrl ? `background-image: url("${track.artUrl}"); background-size: cover;`
                : '';
            // The stylesheet's faint tint marks where a missing cover goes. A
            // real cover hides it only while the cover is square: one cut to
            // a mask leaves it showing in the corners, so it goes with the art.
            const tint = art ? 'background-color: transparent;' : '';
            bin.set_style(`${art} ${tint} ${roundStyle(bin._round)}`);
        }

        if (this._lyrics)
            this._followLyrics(track, progress);

        // A bar being dragged shows where it will land, not where it is.
        for (const bar of this._seekbars) {
            if (!bar.dragging)
                this._showSeek(bar, progress || 0);
        }

        // Hover and press repaint their own button; only playing changes the
        // look of all of them.
        if (this._playing !== wasPlaying) {
            for (const button of this._buttons)
                this._paintButton(button);
        }

        if (this._rating) {
            const {stars, full, empty} = this._rating;
            const filled = Math.max(0, Math.min(5, track.rating || 0));
            if (filled === this._rating.shown)
                return;
            this._rating.shown = filled;
            stars.forEach((bin, i) => bin.set_style(backgroundStyle(i < filled ? full : empty)));
        }
    }
});
