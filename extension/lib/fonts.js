/* The typefaces themes ask for.
 *
 * Themes were laid out around one particular font, and most name a font no
 * Linux desktop has. The ones whose license allows it ship in fonts/, and the
 * rest are drawn in the nearest free face rather than whatever the system
 * falls back to. Used by both the Shell and the preferences, so it imports
 * neither St nor Gtk.
 */

import Gio from 'gi://Gio';

const SUBSTITUTES = {
    'Bebas': ['Bebas Neue'],
    'DIRT2 DEATH': ['Bebas Neue'],
    'Droid Monospace': ['Droid Sans Mono', 'Noto Sans Mono', 'DejaVu Sans Mono'],
    'Droid Sans': ['Open Sans'],
    'Frutiger Linotype': ['Open Sans'],
    'Helvetica': ['Nimbus Sans', 'Liberation Sans'],
    'Lucida Grande': ['Open Sans'],
    'URW Gothic L': ['URW Gothic'],
};

/** The family a theme names, followed by what to draw it in without it. */
export function candidates(family) {
    return [family, ...SUBSTITUTES[family] ?? []];
}

/* Pango keeps fonts added this way for the life of the process and has no call
 * to remove them, so they are added once however often Platter is enabled. */
let added = false;

/** Make the fonts in fonts/ available to this process, installing nothing. */
export function addBundled(extensionPath, fontMap) {
    if (added)
        return;
    added = true;
    const dir = Gio.File.new_for_path(extensionPath).get_child('fonts');
    for (const info of dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null)) {
        if (info.get_name().endsWith('.ttf'))
            fontMap.add_font_file(dir.get_child(info.get_name()).get_path());
    }
}
