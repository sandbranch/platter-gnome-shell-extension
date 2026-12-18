// Test helper: reports Platter's widget over D-Bus and takes screenshots.
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const XML = `<node><interface name="org.sandbranch.PlatterProbe">
<method name="HideOverview"/>
<method name="State"><arg type="s" direction="out"/></method>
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
        const styles = [], texts = [];
        const walk = actor => {
            if (actor instanceof St.Widget && actor.style)
                styles.push(actor.style);
            if (actor instanceof St.Label)
                texts.push(actor.text);
            actor.get_children().forEach(walk);
        };
        if (widget)
            walk(widget);
        return JSON.stringify({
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
