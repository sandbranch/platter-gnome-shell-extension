// A fake MPRIS player for tests/test-shell: one track, playing, with art.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const XML = `<node>
<interface name="org.mpris.MediaPlayer2">
  <property name="Identity" type="s" access="read"/>
</interface>
<interface name="org.mpris.MediaPlayer2.Player">
  <method name="PlayPause"/><method name="Next"/><method name="Previous"/>
  <property name="PlaybackStatus" type="s" access="read"/>
  <property name="Metadata" type="a{sv}" access="read"/>
  <property name="Position" type="x" access="read"/>
  <property name="Volume" type="d" access="readwrite"/>
</interface></node>`;

const player = {
    Identity: 'Test Player',
    PlaybackStatus: 'Playing',
    Position: 30000000,
    Volume: 1.0,
    Metadata: {
        'mpris:trackid': new GLib.Variant('o', '/test/track/1'),
        'mpris:length': new GLib.Variant('x', 180000000),
        'mpris:artUrl': new GLib.Variant('s', 'file:///tmp/art.png'),
        'xesam:title': new GLib.Variant('s', 'Test Track'),
        'xesam:artist': new GLib.Variant('as', ['Test Artist']),
        'xesam:album': new GLib.Variant('s', 'Test Album'),
    },
    PlayPause() {}, Next() {}, Previous() {},
};
const info = Gio.DBusNodeInfo.new_for_xml(XML);
for (const iface of info.interfaces)
    Gio.DBusExportedObject.wrapJSObject(iface, player).export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
Gio.bus_own_name(Gio.BusType.SESSION, 'org.mpris.MediaPlayer2.testplayer', 0, null, null, null);
new GLib.MainLoop(null, false).run();
