/* The desktop at the top of the page: a music strip playing free music, the
 * real Platter themes drawn on the wallpaper by platter-widget.js, and a
 * preferences window with Platter's own settings. Settings are kept in this
 * browser's localStorage, as Platter keeps them in GSettings. */

import {loadTheme, PlatterWidget} from './platter-widget.js';

const desk = document.querySelector('.desk');
const spot = desk.querySelector('.spot');
const audio = desk.querySelector('audio');
const KEY = 'platter-demo-1';

const DEFAULTS = {theme: 'platter-anno', scale: 1, opacity: 1, placement: 'desktop',
    locked: false, hideWhenStopped: false, x: null, y: null, track: 0};
let settings = {...DEFAULTS};
try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* defaults */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* private mode */ } };

const [tracks, themes] = await Promise.all([
    fetch('assets/music/tracks.json').then(r => r.json()),
    fetch('themes/index.json').then(r => r.json()),
]);
if (!themes.some(t => t.id === settings.theme))
    settings.theme = DEFAULTS.theme;
if (!(settings.track < tracks.length))
    settings.track = 0;

// ---- the player -------------------------------------------------------------

const strip = desk.querySelector('.covers');
const now = desk.querySelector('.now');
const playButton = desk.querySelector('[data-act="play"]');
const soundButton = desk.querySelector('[data-act="sound"]');

const time = (s) => (Number.isFinite(s) && s > 0
    ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '');

strip.innerHTML = tracks.map((t, i) => `<button type="button" data-i="${i}" title="${t.title}, ${t.artist}"
    aria-label="Play ${t.title} by ${t.artist}"><img src="assets/music/${t.art}" alt="" width="64" height="64"></button>`).join('');
strip.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (b)
        play(+b.dataset.i);
});

function load(i) {
    settings.track = (i + tracks.length) % tracks.length;
    save();
    const t = tracks[settings.track];
    audio.src = `assets/music/${t.file}`;
    strip.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-current', j === settings.track));
    now.querySelector('.title').textContent = t.title;
    now.querySelector('.artist').textContent = `${t.artist}, ${t.album}`;
    refresh();
}
function play(i) {
    if (i !== undefined && i !== settings.track)
        load(i);
    audio.play().catch(() => refresh());
}
function action(name) {
    if (name === 'previous')
        audio.currentTime > 3 ? (audio.currentTime = 0) : play(settings.track - 1);
    else if (name === 'next')
        play(settings.track + 1);
    else if (name === 'play_pause')
        audio.paused ? play() : audio.pause();
    else if (name === 'mute')
        setSound(audio.muted);
}
function setSound(on) {
    audio.muted = !on;
    soundButton.textContent = on ? 'Sound on' : 'Sound off';
    soundButton.setAttribute('aria-pressed', on);
    if (on && audio.paused)
        play();
}

desk.querySelector('.controls').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b)
        return;
    if (b.dataset.act === 'sound')
        setSound(audio.muted);
    else
        action({prev: 'previous', play: 'play_pause', next: 'next'}[b.dataset.act]);
});
audio.addEventListener('ended', () => play(settings.track + 1));
for (const ev of ['play', 'pause', 'timeupdate', 'loadedmetadata', 'seeked'])
    audio.addEventListener(ev, refresh);

/** The track as Platter's MPRIS reader hands it to the widget. */
function current() {
    const t = tracks[settings.track];
    return {
        title: t.title, artist: t.artist, album: t.album, genre: t.genre || '', year: t.year || '',
        track: t.number ? String(t.number) : '', player: 'This page',
        position: time(audio.currentTime) || (audio.duration ? '0:00' : ''), length: time(audio.duration),
        artUrl: `assets/music/${t.art}`, rating: t.rating || 0,
        status: audio.paused ? (audio.currentTime > 0 ? 'Paused' : 'Stopped') : 'Playing',
    };
}

// ---- the widget -------------------------------------------------------------

let widget = null, building = 0;
const progress = () => (audio.duration ? audio.currentTime / audio.duration : 0);

async function showTheme(id) {
    const ticket = ++building;
    const entry = themes.find(t => t.id === id) || themes[0];
    const theme = await loadTheme(`themes/${entry.id}`);
    if (ticket !== building)
        return;
    widget?.element.remove();
    widget = new PlatterWidget(theme, {
        onAction: action,
        onSeek: (f) => { if (audio.duration) audio.currentTime = f * audio.duration; },
    });
    spot.replaceChildren(widget.element);
    spot.setAttribute('aria-label', `Platter, drawing the ${entry.name} theme`);
    layout();
    refresh();
}

function layout() {
    if (!widget)
        return;
    // A theme wider than a phone's screen is shrunk to fit it.
    const k = Math.min(settings.scale, (desk.clientWidth - 32) / widget.width);
    widget.element.style.transform = `scale(${k})`;
    desk.querySelector('.home').style.minHeight = `${Math.max(300, widget.height * k + 40)}px`;
    spot.style.width = `${widget.width * k}px`;
    spot.style.height = `${widget.height * k}px`;
    spot.style.opacity = settings.opacity;
    spot.classList.toggle('floating', settings.placement === 'floating');
    spot.classList.toggle('locked', settings.locked);
    place();
}

/** Where the widget sits: wherever it was dragged, else on the empty left of the desk. */
function place() {
    const box = desk.getBoundingClientRect();
    const w = spot.offsetWidth, h = spot.offsetHeight;
    let {x, y} = settings;
    if (x === null || y === null) {
        const home = desk.querySelector('.home').getBoundingClientRect();
        x = home.left - box.left + Math.min(40, Math.max(0, home.width - w));
        y = home.top - box.top + Math.max(0, (home.height - h) / 2);
    }
    const strip = desk.querySelector('.player').offsetHeight;
    const maxX = Math.max(0, box.width - w), maxY = Math.max(0, box.height - strip - h);
    spot.style.left = `${Math.round(Math.min(maxX, Math.max(0, x)))}px`;
    spot.style.top = `${Math.round(Math.min(maxY, Math.max(0, y)))}px`;
}
new ResizeObserver(() => layout()).observe(desk);

function refresh() {
    playButton.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
    playButton.classList.toggle('playing', !audio.paused);
    now.querySelector('.time').textContent = audio.duration
        ? `${time(audio.currentTime) || '0:00'} / ${time(audio.duration)}` : '';
    if (!widget)
        return;
    const track = current();
    widget.update(track, progress());
    spot.hidden = settings.hideWhenStopped && track.status !== 'Playing';
}

// Drag to move, unless locked, as Platter does.
spot.addEventListener('pointerdown', (e) => {
    if (settings.locked || e.button !== 0)
        return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY, ox = spot.offsetLeft, oy = spot.offsetTop;
    spot.setPointerCapture(e.pointerId);
    spot.classList.add('dragging');
    const move = (ev) => {
        settings.x = ox + ev.clientX - sx;
        settings.y = oy + ev.clientY - sy;
        place();
    };
    const up = () => {
        spot.removeEventListener('pointermove', move);
        spot.classList.remove('dragging');
        settings.x = spot.offsetLeft;
        settings.y = spot.offsetTop;
        save();
    };
    spot.addEventListener('pointermove', move);
    spot.addEventListener('pointerup', up, {once: true});
    spot.addEventListener('pointercancel', up, {once: true});
});

// ---- the preferences window --------------------------------------------------

const prefs = desk.querySelector('.prefs');
const tabs = prefs.querySelectorAll('[role=tab]');
tabs.forEach(tab => tab.addEventListener('click', () => {
    tabs.forEach(t => t.setAttribute('aria-selected', t === tab));
    prefs.querySelectorAll('[role=tabpanel]').forEach(p => { p.hidden = p.id !== tab.getAttribute('aria-controls'); });
}));

const picker = prefs.querySelector('.picker');
const select = prefs.querySelector('select[name=theme]');
select.innerHTML = themes.map(t => `<option value="${t.id}">${t.name}</option>`).join('');
picker.innerHTML = themes.map(t => `<button type="button" data-id="${t.id}" title="${t.name}, by ${t.author}">
    <img src="assets/thumbs/${t.id}.webp" alt="" loading="lazy"><span>${t.name}</span></button>`).join('');

function chooseTheme(id, {scroll = true} = {}) {
    settings.theme = id;
    save();
    select.value = id;
    picker.querySelectorAll('button').forEach(b => {
        const on = b.dataset.id === id;
        b.setAttribute('aria-pressed', on);
        // Scroll the picker alone, never the page around it.
        if (on && scroll)
            picker.scrollTop = b.offsetTop - (picker.clientHeight - b.offsetHeight) / 2;
    });
    showTheme(id);
}
picker.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-id]');
    if (b)
        chooseTheme(b.dataset.id, {scroll: false});
});
select.addEventListener('change', () => chooseTheme(select.value));
prefs.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => {
    const i = themes.findIndex(t => t.id === settings.theme);
    chooseTheme(themes[(i + +b.dataset.step + themes.length) % themes.length].id);
}));

for (const input of prefs.querySelectorAll('input[type=range]')) {
    const key = input.name;
    const out = input.closest('.row').querySelector('output');
    const show = () => { out.textContent = key === 'opacity' ? `${Math.round(settings[key] * 100)}%` : `${(+settings[key]).toFixed(2)}×`; };
    input.value = settings[key];
    show();
    input.addEventListener('input', () => { settings[key] = +input.value; show(); layout(); save(); });
}
for (const input of prefs.querySelectorAll('input[type=checkbox]')) {
    input.checked = settings[input.name];
    input.addEventListener('change', () => { settings[input.name] = input.checked; layout(); refresh(); save(); });
}
prefs.querySelectorAll('[data-placement]').forEach(b => {
    b.setAttribute('aria-pressed', b.dataset.placement === settings.placement);
    b.addEventListener('click', () => {
        settings.placement = b.dataset.placement;
        prefs.querySelectorAll('[data-placement]').forEach(x => x.setAttribute('aria-pressed', x === b));
        layout();
        save();
    });
});
prefs.querySelector('[data-act="reset"]').addEventListener('click', () => {
    Object.assign(settings, {x: null, y: null});
    save();
    place();
});

// The gallery below: a click on a theme puts it on the desktop.
document.querySelectorAll('#themes .tile[data-id]').forEach(tile => {
    tile.addEventListener('click', () => {
        chooseTheme(tile.dataset.id);
        desk.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
    });
});

// ---- start -------------------------------------------------------------------

load(settings.track);
chooseTheme(settings.theme);
setSound(false);
// Muted, so browsers let it start on its own. If one still refuses, the
// play button and the theme's own button start it.
audio.muted = true;
play();
