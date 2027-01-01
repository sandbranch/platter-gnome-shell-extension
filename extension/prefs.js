/* Platter preferences. */

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _, ngettext} from
    'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import * as Fonts from './lib/fonts.js';
import * as Theme from './lib/theme.js';
import * as Import from './prefs/import.js';
import * as Port from './prefs/port.js';
import * as Unpack from './prefs/unpack.js';

export default class PlatterPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        // Prefs run in their own process, which needs the bundled themes
        // registered as much as the Shell does.
        this._bundled = Theme.registerBundled(this.path);
        Fonts.addBundled(this.path, window.get_pango_context().get_font_map());
        window.add(this._themePage(window, settings));
        window.add(this._placementPage(settings));
        window.connect('close-request', () => {
            this._preview = null;
            this._fonts = null;
            this._themes = null;
        });
    }

    _themePage(window, settings) {
        const page = new Adw.PreferencesPage({
            title: _('Theme'), icon_name: 'applications-graphics-symbolic',
        });

        const group = new Adw.PreferencesGroup({
            title: _('Theme'),
            description: _('Themes are read from the extension, from ' +
                '~/.local/share/platter/themes, from /usr/share/platter/themes, and ' +
                'from an extra directory if you name one.'),
        });
        page.add(group);

        const row = new Adw.ComboRow({title: _('Theme')});
        group.add(row);

        // A theme's name says little about how it looks, so the selected
        // theme's preview is shown under the list.
        this._preview = new Gtk.Picture({
            content_fit: Gtk.ContentFit.CONTAIN,
            height_request: 190,
            can_shrink: true,
            margin_top: 12,
            margin_bottom: 6,
        });
        group.add(this._preview);

        this._fonts = new Adw.ActionRow({
            title: _('Fonts'),
            subtitle_lines: 0,
            visible: false,
        });
        const fontHelp = new Gtk.LinkButton({
            label: _('Where to get them'),
            uri: `${this.metadata.url}/blob/main/docs/fonts.md`,
            valign: Gtk.Align.CENTER,
        });
        this._fonts.add_suffix(fontHelp);
        group.add(this._fonts);

        this._fillThemes(row, settings);
        row.connect('notify::selected', () => {
            if (this._filling)
                return;   // the list being refilled, not the user choosing
            const chosen = this._themes[row.get_selected()];
            if (!chosen)
                return;
            if (chosen.id !== settings.get_string('theme'))
                settings.set_string('theme', chosen.id);
            this._showPreview(chosen);
        });

        const extra = new Adw.EntryRow({title: _('Extra theme directory')});
        extra.set_text(settings.get_string('theme-path'));
        extra.connect('changed', () => {
            settings.set_string('theme-path', extra.get_text());
            this._fillThemes(row, settings);
        });
        group.add(extra);

        page.add(this._importGroup(window, row, settings));

        const look = new Adw.PreferencesGroup({title: _('Appearance')});
        page.add(look);
        look.add(this._spin(settings, 'scale', _('Scale'),
            {lower: 0.25, upper: 4, step: 0.05, digits: 2}));
        look.add(this._spin(settings, 'opacity', _('Opacity'),
            {lower: 0.1, upper: 1, step: 0.05, digits: 2}));
        return page;
    }

    /* ---- importing ------------------------------------------------------ */

    _importGroup(window, themeRow, settings) {
        const group = new Adw.PreferencesGroup({
            title: _('Add a theme'),
            description: _('Platter converts themes made for CoverGloobus and ' +
                'NowPlaying. Point it at the folder or the archive exactly as ' +
                'you downloaded it.'),
        });

        const status = new Adw.ActionRow({title: _('Import a theme')});
        const folder = new Gtk.Button({
            label: _('Folder…'), valign: Gtk.Align.CENTER,
        });
        const archive = new Gtk.Button({
            label: _('Archive…'), valign: Gtk.Align.CENTER,
        });
        status.add_suffix(folder);
        status.add_suffix(archive);
        group.add(status);

        folder.connect('clicked', () => {
            const dialog = new Gtk.FileDialog({title: _('Choose a theme folder')});
            dialog.select_folder(window, null, (self, result) => {
                let chosen;
                try {
                    chosen = self.select_folder_finish(result);
                } catch (e) {
                    return;  // the user changed their mind, which is not an error
                }
                this._runImport(chosen.get_path(), status, themeRow, settings)
                    .catch(e => logError(e, 'Platter: import failed'));
            });
        });

        archive.connect('clicked', () => {
            if (!Unpack.haveExtractor()) {
                status.set_subtitle(_('No archive tool is installed here. ' +
                    'Unpack the theme yourself and import the folder.'));
                return;
            }
            const filter = new Gtk.FileFilter({name: _('Theme archives')});
            for (const pattern of ['*.zip', '*.7z', '*.tar', '*.tar.gz', '*.tgz',
                '*.tar.bz2', '*.tar.xz', '*.rar'])
                filter.add_pattern(pattern);
            const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
            filters.append(filter);

            const dialog = new Gtk.FileDialog({
                title: _('Choose a theme archive'), filters, default_filter: filter,
            });
            dialog.open(window, null, (self, result) => {
                let chosen;
                try {
                    chosen = self.open_finish(result);
                } catch (e) {
                    return;
                }
                this._runImport(chosen.get_path(), status, themeRow, settings)
                    .catch(e => logError(e, 'Platter: import failed'));
            });
        });

        const where = new Adw.ActionRow({
            title: _('Converted themes are kept in'),
            subtitle: Port.userThemeDir(),
        });
        const open = new Gtk.Button({
            icon_name: 'folder-open-symbolic', valign: Gtk.Align.CENTER,
            tooltip_text: _('Open this folder'),
        });
        open.connect('clicked', () => {
            const path = Port.userThemeDir();
            GLib.mkdir_with_parents(path, 0o755);
            Gio.AppInfo.launch_default_for_uri(
                Gio.File.new_for_path(path).get_uri(), null);
        });
        where.add_suffix(open);
        group.add(where);
        return group;
    }

    async _runImport(path, status, themeRow, settings) {
        if (!path)
            return;
        // Conversion is quick but not instant, and a window that does nothing
        // for a second looks broken. Say what is happening before starting.
        status.set_subtitle(_('Converting…'));
        let result;
        try {
            result = await Import.importFrom(path);
        } catch (e) {
            // importFrom reports failures in its result; this is only for a
            // bug in it, which should still say something rather than leave
            // "Converting…" up for good.
            logError(e, 'Platter: import failed');
            status.set_subtitle(_('The import failed: %s').format(e.message));
            return;
        }
        if (!this._preview)
            return;
        status.set_subtitle(summarise(result));

        if (!result.installed.length)
            return;
        await this._fillThemes(themeRow, settings);
        if (!this._preview)
            return;
        // Switch to what was just imported: it is what the user came here for,
        // and a theme they cannot see the effect of is a theme they will assume
        // failed to import.
        const last = result.installed[result.installed.length - 1];
        settings.set_string('theme', last.id);
        const index = this._themes.findIndex(t => t.id === last.id);
        if (index >= 0)
            themeRow.set_selected(index);
    }

    /* ---- the theme list ------------------------------------------------- */

    /** The shipped preview for a theme, or nothing if it has none. */
    _showPreview(theme) {
        // Bundled themes carry only thumbnail.jpg. A theme converted or
        // copied in on this machine keeps its full-size screenshot or
        // preview, which is better to look at.
        const file = ['screenshot.png', 'screenshot.jpg', 'thumbnail.jpg', 'preview.png']
            .map(name => Theme.themeFile(theme, name)).find(f => f);
        if (file)
            this._preview.set_file(file);
        this._preview.set_visible(Boolean(file));
        this._showFonts(theme.fonts);
    }

    /* The preview was made with the theme's own fonts, so say when the widget
     * is going to look different for want of them. */
    _showFonts(wanted) {
        const installed = new Set(this._fonts.get_pango_context().list_families()
            .map(family => family.get_name()));
        const missing = wanted.filter(name => !installed.has(name)).map(name => {
            const instead = Fonts.candidates(name).find(other => installed.has(other));
            return instead
                ? _('%s is not installed, so %s is used instead').format(name, instead)
                : _('%s is not installed').format(name);
        });
        this._fonts.set_subtitle(missing.join('\n'));
        this._fonts.set_visible(missing.length > 0);
    }

    _hidePreview() {
        this._preview.set_visible(false);
        this._fonts.set_visible(false);
    }

    async _fillThemes(row, settings) {
        const paths = Theme.searchPaths(this.path, settings.get_string('theme-path'),
            this._bundled);
        const themes = await Theme.listThemes(paths);
        if (!this._preview)
            return;   // the window closed while themes were loading
        this._themes = themes;

        const model = new Gtk.StringList();
        for (const theme of this._themes)
            model.append(`${theme.name}  (${theme.id})`);

        // A new model selects its first entry, and notify::selected cannot
        // tell that from the user picking it. Without this guard, opening the
        // preferences would save the first theme in the list over the one in
        // use.
        const current = this._themes.findIndex(
            t => t.id === settings.get_string('theme'));
        this._filling = true;
        try {
            row.set_model(model);
            if (current >= 0)
                row.set_selected(current);
        } finally {
            this._filling = false;
        }
        row.set_subtitle(this._themes.length
            ? '' : _('No themes found'));

        if (current >= 0)
            this._showPreview(this._themes[current]);
        else
            this._hidePreview();
    }

    /* ---- placement ------------------------------------------------------ */

    _placementPage(settings) {
        const page = new Adw.PreferencesPage({
            title: _('Placement'), icon_name: 'video-display-symbolic',
        });

        const where = new Adw.PreferencesGroup({
            title: _('Where it sits'),
            description: _('On the desktop it lives behind your windows, the ' +
                'way CoverGloobus did. Floating keeps it above everything.'),
        });
        page.add(where);

        const placement = new Adw.ComboRow({
            title: _('Placement'),
            model: new Gtk.StringList({
                strings: [_('On the desktop'), _('Floating above windows')],
            }),
        });
        placement.set_selected(settings.get_string('placement') === 'floating' ? 1 : 0);
        placement.connect('notify::selected', () =>
            settings.set_string('placement',
                placement.get_selected() === 1 ? 'floating' : 'desktop'));
        where.add(placement);

        where.add(this._spin(settings, 'monitor', _('Monitor'), {
            lower: -1, upper: 8,
            subtitle: _('minus one follows the primary monitor'),
        }));
        where.add(this._spin(settings, 'position-x', _('Left offset'),
            {lower: 0, upper: 10000}));
        where.add(this._spin(settings, 'position-y', _('Top offset'),
            {lower: 0, upper: 10000}));

        const locked = new Adw.SwitchRow({
            title: _('Lock in place'), subtitle: _('Stop the widget being dragged'),
        });
        settings.bind('locked', locked, 'active', Gio.SettingsBindFlags.DEFAULT);
        where.add(locked);

        const player = new Adw.PreferencesGroup({title: _('Player')});
        page.add(player);

        const preferred = new Adw.EntryRow({title: _('Preferred player')});
        preferred.set_text(settings.get_string('preferred-player'));
        preferred.connect('changed', () =>
            settings.set_string('preferred-player', preferred.get_text()));
        player.add(preferred);

        const hideStopped = new Adw.SwitchRow({
            title: _('Hide when nothing is playing'),
        });
        settings.bind('hide-when-stopped', hideStopped, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        player.add(hideStopped);

        const lyrics = new Adw.SwitchRow({
            title: _('Show lyrics'),
            subtitle: _('From the player, or a .lrc or .txt file beside the music. ' +
                'Middle-click the widget to switch this.'),
        });
        settings.bind('show-lyrics', lyrics, 'active', Gio.SettingsBindFlags.DEFAULT);
        player.add(lyrics);

        const showNoPlayer = new Adw.SwitchRow({
            title: _('Stay visible with no player running'),
            subtitle: _('Useful while designing a theme'),
        });
        settings.bind('show-when-no-player', showNoPlayer, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        player.add(showNoPlayer);

        return page;
    }

    _spin(settings, key, title, {lower, upper, step = 1, digits = 0, subtitle = ''}) {
        const row = new Adw.SpinRow({
            title, subtitle, digits,
            adjustment: new Gtk.Adjustment({lower, upper, step_increment: step}),
        });
        settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }
}

/** A one-line account of an import, for the status row. */
function summarise({installed, failures}) {
    const parts = [];
    if (installed.length === 1) {
        parts.push(_('Installed %s').format(installed[0].theme.name));
    } else if (installed.length) {
        parts.push(ngettext('Installed %d theme', 'Installed %d themes',
            installed.length).format(installed.length));
    }

    const lossy = installed.filter(r => !r.report.clean).length;
    if (lossy) {
        parts.push(ngettext('%d converted with losses, see port.json',
            '%d converted with losses, see port.json', lossy).format(lossy));
    }
    if (failures.length) {
        parts.push(ngettext('%d could not be converted',
            '%d could not be converted', failures.length).format(failures.length));
    }
    return parts.join('. ') || _('Nothing to import');
}
