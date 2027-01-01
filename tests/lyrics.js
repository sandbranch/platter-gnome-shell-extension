// Checks the lyrics parser: gjs -m tests/lyrics.js
import * as Lyrics from '../extension/lib/lyrics.js';

let failed = 0;
function check(what, got, want) {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    print(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : `: ${JSON.stringify(got)}`}`);
    failed += !ok;
}

const song = Lyrics.parse('[ar:Someone]\n[00:10.50]one\r\n[00:05][01:00.25]chorus\n');
check('times are read, repeated and sorted', song, [
    {text: 'chorus', us: 5000000}, {text: 'one', us: 10500000}, {text: 'chorus', us: 60250000}]);
check('before the first line there is no current one', Lyrics.currentLine(song, 0, 0), -1);
check('the current line is the last one started', Lyrics.currentLine(song, 11000000, 0), 1);
check('an offset moves the lines earlier', Lyrics.parse('[offset:500]\n[00:01.00]a'), [{text: 'a', us: 500000}]);
const plain = Lyrics.parse('a\nb\nc\nd');
check('plain lyrics follow the progress', Lyrics.currentLine(plain, 0, 0.5), 2);
check('and stop at the last line', Lyrics.currentLine(plain, 0, 1), 3);
check('blank text is no lyrics', Lyrics.parse('\n \n'), []);

const {default: Gio} = await import('gi://Gio');
const {default: GLib} = await import('gi://GLib');
const dir = GLib.Dir.make_tmp('platter-lyrics-XXXXXX');
GLib.file_set_contents(`${dir}/a song.lrc`, '[00:01.00]beside');
const url = Gio.File.new_for_path(`${dir}/a song.flac`).get_uri();
check('a .lrc beside the file is found', await Lyrics.load({lyrics: '', url}, null), [{text: 'beside', us: 1000000}]);
check('a stream has none', await Lyrics.load({lyrics: '', url: 'https://example.org/a.mp3'}, null), []);
GLib.unlink(`${dir}/a song.lrc`);
check('nor does a file with nothing beside it', await Lyrics.load({lyrics: '', url}, null), []);
GLib.rmdir(dir);
if (failed)
    throw new Error(`${failed} failed`);
