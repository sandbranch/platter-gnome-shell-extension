/* Finding a track's lyrics, and knowing which line is being sung.
 *
 * They come from the player (xesam:asText) or from a .lrc or .txt file with
 * the same name beside the music file. Nothing is looked up online.
 */

import Gio from 'gi://Gio';

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');

const TIME_TAG = /\[(\d+):(\d+(?:[.:]\d+)?)\]/g;
const INFO_TAG = /^\[[a-z]+:.*\]$/i;

/**
 * Lyrics as [{text, us}]. us is when the line starts, in microseconds, or null
 * for every line when the lyrics carry no times.
 */
export function parse(text) {
    const timed = [], plain = [];
    const offset = Number(text.match(/^\[offset:\s*([+-]?\d+)\s*\]/im)?.[1] ?? 0) * 1000;
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (INFO_TAG.test(line))
            continue;
        const words = line.replace(TIME_TAG, '').trim();
        plain.push({text: words, us: null});
        // One line can carry several times, for a chorus that comes back.
        for (const [, minutes, seconds] of line.matchAll(TIME_TAG)) {
            const us = (Number(minutes) * 60 + Number(seconds.replace(':', '.'))) * 1e6;
            // A positive offset means the words should appear sooner.
            timed.push({text: words, us: Math.max(0, us - offset)});
        }
    }
    if (timed.length)
        return timed.sort((a, b) => a.us - b.us);
    return plain.some(line => line.text) ? plain : [];
}

/** The line to show as current. Lyrics without times follow the track's progress. */
export function currentLine(lines, positionUs, progress) {
    if (lines[0]?.us === null)
        return Math.min(lines.length - 1, Math.floor(progress * lines.length));
    return lines.findLastIndex(line => line.us <= positionUs);
}

/** The track's lyrics, parsed, or an empty list when there are none. */
export async function load(track, cancellable) {
    if (track.lyrics)
        return parse(track.lyrics);
    if (!track.url.startsWith('file://'))
        return [];
    const base = track.url.replace(/\.[^./]*$/, '');
    for (const suffix of ['.lrc', '.txt']) {
        try {
            const [bytes] = await Gio.File.new_for_uri(`${base}${suffix}`)
                .load_contents_async(cancellable);
            return parse(new TextDecoder().decode(bytes));
        } catch (e) {
            if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                throw e;
        }
    }
    return [];
}
