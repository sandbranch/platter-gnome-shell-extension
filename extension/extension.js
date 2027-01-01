/* Platter - the album art of whatever is playing, on your desktop. */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {PlayerWatcher} from './lib/mpris.js';
import {PlatterWidget} from './lib/widget.js';
import * as Fonts from './lib/fonts.js';
import * as Lyrics from './lib/lyrics.js';
import * as Theme from './lib/theme.js';

/* Named window edge that must stay reachable, in pixels, when a stale
 * offset - saved for another monitor, another theme's size, or before
 * monitor geometry had settled at login - would otherwise put the whole
 * widget outside the visible area with no on-screen way to drag it back. */
const MIN_VISIBLE = 32;

function clampToMonitor(x, y, width, height, monitor) {
    const visibleW = Math.min(MIN_VISIBLE, width);
    const visibleH = Math.min(MIN_VISIBLE, height);
    const clampedX = Math.min(Math.max(x, monitor.x - width + visibleW),
        monitor.x + monitor.width - visibleW);
    const clampedY = Math.min(Math.max(y, monitor.y - height + visibleH),
        monitor.y + monitor.height - visibleH);
    return [clampedX, clampedY];
}

export default class PlatterExtension extends Extension {
    enable() {
        this._bundled = Theme.registerBundled(this.path);
        Fonts.addBundled(this.path, global.stage.create_pango_context().get_font_map());
        this._generation = 0;
        this._settings = this.getSettings();
        this._watcher = new PlayerWatcher();
        this._watcher.connectObject('changed', () => this._update(), this);

        this._settings.connectObject(
            'changed::theme', () => this._rebuild(),
            'changed::theme-path', () => this._rebuild(),
            'changed::placement', () => this._rebuild(),
            'changed::monitor', () => this._position(),
            'changed::position-x', () => this._position(),
            'changed::position-y', () => this._position(),
            'changed::anchor', () => this._position(),
            'changed::scale', () => this._rebuild(),
            'changed::opacity', () => this._applyOpacity(),
            'changed::show-lyrics', () => this._updateLyrics(),
            'changed::preferred-player',
            () => this._watcher.setPreferred(this._settings.get_string('preferred-player')),
            this);

        Main.layoutManager.connectObject('monitors-changed', () => this._position(), this);
        // A desktop window (DING) can arrive, leave, or be restacked at any
        // time, and a desktop-placed widget has to stay just above it.
        global.display.connectObject('restacked', () => this._stackOnDesktop(), this);

        // The overview transforms the workspaces in 3D, but chrome is never
        // transformed with them, so a floating widget would hang flat in front
        // of the animation. It hides while the overview is up.
        Main.overview.connectObject(
            'showing', () => this._update(),
            'hidden', () => this._update(),
            this);

        this._watcher.setPreferred(this._settings.get_string('preferred-player'));
        this._rebuild();
    }

    disable() {
        this._settings.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        global.display.disconnectObject(this);
        Main.overview.disconnectObject(this);
        this._watcher.disconnectObject(this);
        this._generation++;   // strand any rebuild in flight
        this._teardown();
        this._watcher.destroy();
        this._watcher = null;
        this._settings = null;
        Theme.unregisterBundled();
    }

    _teardown() {
        if (!this._widget)
            return;
        // A rebuild can land mid-drag; the stage grab would outlive the widget.
        this._grab?.dismiss();
        this._grab = null;
        this._widget.disconnectObject(this);
        const parent = this._widget.get_parent();
        if (parent === Main.layoutManager.uiGroup) {
            Main.layoutManager.removeChrome(this._widget);
        } else {
            Main.layoutManager.untrackChrome(this._widget);
            parent?.remove_child(this._widget);
        }
        this._widget.destroy();
        this._widget = null;
        this._cancelLyrics();
    }

    /** Load the configured theme and put a widget on screen. */
    async _rebuild() {
        this._teardown();
        // Settings arrive in bursts (prefs writes theme and scale together),
        // and each change starts a rebuild that waits on the theme loading.
        // Only the latest rebuild may put a widget on screen; an earlier one
        // that finishes loading after it is abandoned.
        const generation = ++this._generation;

        const paths = Theme.searchPaths(this.path,
            this._settings.get_string('theme-path'), this._bundled);
        const id = this._settings.get_string('theme');
        let dir = Theme.find(id, paths);
        if (!dir) {
            // A theme can leave the bundle (T-tip did, over its licence), or
            // live in an extra directory that is not mounted today. Draw the
            // default rather than nothing, and leave the setting alone, so
            // the chosen theme comes back by itself once it can be found.
            const fallback = this._settings.get_default_value('theme').unpack();
            log(`Platter: theme "${id}" not found in ${paths.join(', ')}; ` +
                `showing "${fallback}" instead`);
            dir = fallback !== id ? Theme.find(fallback, paths) : null;
            if (!dir)
                return;
        }
        const theme = await Theme.load(dir);
        if (!theme)
            return;   // load() has already said why
        if (!this._settings || generation !== this._generation)
            return;   // disabled, or superseded, while the theme was loading

        this._widget = new PlatterWidget(theme, this._settings.get_double('scale'));
        this._widget.connectObject(
            'action', (widget, action) => this._act(action),
            'seek', (widget, fraction) => this._watcher.seek(fraction),
            this);
        this._addDragging();

        // desktop sits behind windows, the way the original did; floating rides
        // above everything. Chrome is tracked so it survives overview and hot
        // corners without being treated as a window.
        if (this._settings.get_string('placement') === 'floating') {
            Main.layoutManager.addTopChrome(this._widget, {trackFullscreen: true});
        } else {
            this._stackOnDesktop();
            // In an X11 session on shell 48 and 49, an actor outside the stage
            // input region never sees a click: it goes to the X window below.
            // Tracking adds the widget to that region (affectsInputRegion
            // defaults to true there). Shell 50 has no input region and no
            // such parameter, so there it changes nothing.
            Main.layoutManager.trackChrome(this._widget);
        }

        this._applyOpacity();
        this._position();
        this._update();
    }

    /* Behind the windows, the way CoverGloobus sat, and still clickable.
     *
     * The background group takes clicks: the shell hangs its own right-click
     * menu there. But a desktop icons extension (DING, which Ubuntu runs by
     * default) covers the whole desktop with a transparent window of the
     * desktop type, stacked above the background, and that window took every
     * click meant for the widget's buttons. So when there is one, the widget
     * goes into the window stack directly above it, which is still below every
     * ordinary window. Mutter reorders window actors on every restack, so this
     * runs again each time; with no desktop window it is the background group,
     * as before. */
    _stackOnDesktop() {
        const widget = this._widget;
        if (!widget || this._settings.get_string('placement') === 'floating')
            return;

        const group = global.window_group;
        const desktop = group.get_children().filter(actor => actor instanceof Meta.WindowActor &&
            actor.get_meta_window().get_window_type() === Meta.WindowType.DESKTOP).at(-1);
        // _backgroundGroup is private, but it is the only layer that sits
        // between the wallpaper and the windows.
        const parent = desktop ? group : Main.layoutManager._backgroundGroup;

        if (widget.get_parent() !== parent) {
            widget.get_parent()?.remove_child(widget);
            parent.add_child(widget);
        }
        if (desktop)
            group.set_child_above_sibling(widget, desktop);
    }

    _act(action) {
        const method = {
            play_pause: 'PlayPause', next: 'Next', previous: 'Previous',
        }[action];
        if (method)
            this._watcher.invoke(method);
        else if (action === 'mute')
            this._watcher.toggleMute();
        else if (action === 'quit')
            this._settings.set_boolean('hide-when-stopped', true);
        else
            log(`Platter: a button declared an action nothing handles: ${action}`);
    }

    _update() {
        if (!this._widget)
            return;
        const track = this._watcher.track;
        this._widget.update(track, this._watcher.progress);
        this._updateLyrics();

        const noPlayer = this._watcher.players.length === 0;
        const stopped = track.status !== 'Playing';
        const hide = Main.overview.visibleTarget ||
            (noPlayer && !this._settings.get_boolean('show-when-no-player')) ||
            (stopped && this._settings.get_boolean('hide-when-stopped'));
        this._widget.visible = !hide;
        this._placeLyrics();
    }

    _cancelLyrics() {
        this._lyricsCancellable?.cancel();
        this._lyricsCancellable = null;
        this._lyricsKey = null;
    }

    /* Runs on every update, so lyrics are only looked up when the track is not
     * the one they were last looked up for. */
    async _updateLyrics() {
        if (!this._widget)
            return;
        if (!this._settings.get_boolean('show-lyrics')) {
            this._cancelLyrics();
            this._widget.hideLyrics();
            return;
        }
        const track = this._watcher.track;
        const key = [track.url, track.title, track.artist, track.lyrics].join('\n');
        if (key === this._lyricsKey)
            return;
        this._cancelLyrics();
        this._lyricsKey = key;
        const cancellable = this._lyricsCancellable = new Gio.Cancellable();

        let lines = [];
        try {
            lines = await Lyrics.load(track, cancellable);
        } catch (e) {
            if (!cancellable.is_cancelled())
                logError(e, 'Platter: could not read the lyrics');
        }
        if (cancellable.is_cancelled())
            return;
        this._widget.showLyrics(lines, _('No lyrics for this track'));
        this._widget.update(this._watcher.track, this._watcher.progress);
        this._placeLyrics();
    }

    _placeLyrics() {
        const monitor = this._monitor();
        if (monitor)
            this._widget.placeLyrics(monitor);
    }

    _applyOpacity() {
        if (this._widget)
            this._widget.opacity = Math.round(this._settings.get_double('opacity') * 255);
    }

    _monitor() {
        const index = this._settings.get_int('monitor');
        return Main.layoutManager.monitors[index] ?? Main.layoutManager.primaryMonitor;
    }

    /* Offsets are measured from a corner rather than from the origin, so a
     * widget parked at the bottom right stays parked there when the resolution
     * changes or a monitor is unplugged - which is the whole reason a desktop
     * widget gets moved and never moved back. */
    _position() {
        if (!this._widget)
            return;
        const monitor = this._monitor();
        if (!monitor)
            return;

        const anchor = this._settings.get_string('anchor');
        const [width, height] = [this._widget.width, this._widget.height];
        const dx = this._settings.get_int('position-x');
        const dy = this._settings.get_int('position-y');

        const x = anchor.endsWith('right')
            ? monitor.x + monitor.width - width - dx : monitor.x + dx;
        const y = anchor.startsWith('bottom')
            ? monitor.y + monitor.height - height - dy : monitor.y + dy;

        const [clampedX, clampedY] = clampToMonitor(x, y, width, height, monitor);
        this._widget.set_position(Math.round(clampedX), Math.round(clampedY));
        this._placeLyrics();
    }

    /** Drag to move, unless locked. Where it lands is where it stays. */
    _addDragging() {
        const widget = this._widget;
        let startX = 0, startY = 0, originX = 0, originY = 0;

        widget.connectObject('button-press-event', (actor, event) => {
            // CoverGloobus showed the lyrics on a middle click.
            if (event.get_button() === Clutter.BUTTON_MIDDLE) {
                this._settings.set_boolean('show-lyrics', !this._settings.get_boolean('show-lyrics'));
                return Clutter.EVENT_STOP;
            }
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            if (this._settings.get_boolean('locked'))
                return Clutter.EVENT_PROPAGATE;
            // A press on a control belongs to that control. St.Button holds
            // an implicit grab between press and release, and a stage grab
            // taken here would cancel it, so the button would never emit
            // clicked. Only bare canvas starts a drag. The press event carries
            // no usable source actor, so ask the stage what is under the
            // pointer.
            const [pressX, pressY] = event.get_coords();
            if (global.stage.get_actor_at_pos(
                Clutter.PickMode.REACTIVE, pressX, pressY) !== widget)
                return Clutter.EVENT_PROPAGATE;
            [startX, startY] = event.get_coords();
            [originX, originY] = widget.get_position();
            this._grab = global.stage.grab(widget);
            return Clutter.EVENT_STOP;
        }, this);

        widget.connectObject('motion-event', (actor, event) => {
            if (!this._grab)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            widget.set_position(originX + (x - startX), originY + (y - startY));
            return Clutter.EVENT_STOP;
        }, this);

        widget.connectObject('button-release-event', () => {
            if (!this._grab)
                return Clutter.EVENT_PROPAGATE;
            this._grab.dismiss();
            this._grab = null;
            const monitor = this._monitor();
            if (!monitor)
                return Clutter.EVENT_STOP;

            // Store where it landed as a distance from its anchor corner, so
            // dropping it near an edge keeps it near that edge for good.
            const anchor = this._settings.get_string('anchor');
            const [width, height] = [widget.width, widget.height];
            const [droppedX, droppedY] = widget.get_position();
            const [x, y] = clampToMonitor(droppedX, droppedY, width, height, monitor);
            widget.set_position(Math.round(x), Math.round(y));
            this._settings.set_int('position-x', Math.round(anchor.endsWith('right')
                ? monitor.x + monitor.width - width - x : x - monitor.x));
            this._settings.set_int('position-y', Math.round(anchor.startsWith('bottom')
                ? monitor.y + monitor.height - height - y : y - monitor.y));
            return Clutter.EVENT_STOP;
        }, this);
    }
}
