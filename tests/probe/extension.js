// Test helper: reports Platter's widget over D-Bus and takes screenshots.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const XML = `<node><interface name="org.sandbranch.PlatterProbe">
<method name="HideOverview"/>
<method name="State"><arg type="s" direction="out"/></method>
<method name="Click"><arg type="i" direction="in"/><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
<method name="Drag"><arg type="i" direction="in"/><arg type="i" direction="in"/><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
<method name="Screenshot"><arg type="s" direction="in"/><arg type="s" direction="out"/></method>
</interface></node>`;

export default class Probe extends Extension {
    enable() {
        this._obj = Gio.DBusExportedObject.wrapJSObject(XML, this);
        this._obj.export(Gio.DBus.session, '/org/sandbranch/PlatterProbe');
        this._name = Gio.bus_own_name(Gio.BusType.SESSION, 'org.sandbranch.PlatterProbe', 0, null, null, null);
    }

    disable() {
        this._obj.unexport();
        Gio.bus_unown_name(this._name);
    }

    _pointerDevice() {
        // Clutter.get_default_backend went away in 51.
        const backend = Clutter.get_default_backend?.() ?? global.stage.context.get_backend();
        this._pointer ??= backend.get_default_seat()
            .create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        return this._pointer;
    }

    async _steps(...steps) {
        for (const step of steps) {
            step(this._pointerDevice(), GLib.get_monotonic_time());
            await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
                resolve();
                return GLib.SOURCE_REMOVE;
            }));
        }
    }

    async ClickAsync([x, y, button], invocation) {
        const code = [0, Clutter.BUTTON_PRIMARY, Clutter.BUTTON_MIDDLE][button];
        await this._steps(
            (p, t) => p.notify_absolute_motion(t, x, y),
            (p, t) => p.notify_button(t, code, Clutter.ButtonState.PRESSED),
            (p, t) => p.notify_button(t, code, Clutter.ButtonState.RELEASED));
        invocation.return_value(null);
    }

    async DragAsync([x, y, dx, dy], invocation) {
        await this._steps(
            (p, t) => p.notify_absolute_motion(t, x, y),
            (p, t) => p.notify_button(t, Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED),
            (p, t) => p.notify_absolute_motion(t, x + dx / 2, y + dy / 2),
            (p, t) => p.notify_absolute_motion(t, x + dx, y + dy),
            (p, t) => p.notify_button(t, Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED));
        invocation.return_value(null);
    }

    HideOverview() {
        Main.overview.hide();
    }

    _widget() {
        const find = actor => {
            if (actor.constructor.name.includes('PlatterWidget'))
                return actor;
            for (const child of actor.get_children()) {
                const found = find(child);
                if (found)
                    return found;
            }
            return null;
        };
        return find(global.stage);
    }

    State() {
        const ext = Main.extensionManager.lookup('platter@sandbranch.github.io');
        const widget = this._widget();
        const styles = [], texts = [], fonts = [];
        const walk = actor => {
            if (actor instanceof St.Widget && actor.style)
                styles.push(actor.style);
            if (actor instanceof St.Label) {
                texts.push(actor.text);
                const layout = actor.clutter_text.get_layout();
                fonts.push(layout.get_context().load_font(layout.get_font_description())
                    .describe().get_family());
            }
            actor.get_children().forEach(walk);
        };
        if (widget)
            walk(widget);
        const center = actor => {
            const [x, y] = actor.get_transformed_position();
            return [Math.round(x + actor.width / 2), Math.round(y + actor.height / 2)];
        };
        const play = widget?._buttons.find(b => b._action === 'play_pause');
        return JSON.stringify({
            playButton: play ? center(play) : null,
            corner: widget ? [Math.round(widget.x + 3), Math.round(widget.y + 3)] : null,
            lyrics: widget?._lyrics?.labels.find(l => l.has_style_pseudo_class('selected'))?.text ?? null,
            fonts,
            state: ext ? ['', 'ACTIVE', 'INACTIVE', 'ERROR'][ext.state] ?? String(ext.state) : 'missing',
            error: ext?.error ?? '',
            visible: widget?.visible ?? false,
            layers: widget?.get_n_children() ?? 0,
            styles, texts,
        });
    }

    async ScreenshotAsync([path], invocation) {
        const stream = Gio.File.new_for_path(path).replace(null, false, 0, null);
        await new Shell.Screenshot().screenshot(false, stream);
        stream.close(null);
        invocation.return_value(new imports.gi.GLib.Variant('(s)', [path]));
    }
}
