/* Drawing a Platter theme in the browser.
 *
 * A port of extension/lib/widget.js to HTML elements, kept line for line
 * where it can be: the same layers, the same seekbar arithmetic (taken from
 * CoverGloobus 1.7, which every theme's offsets were tuned against), the same
 * playing/stopped visibility, %format fields and maxchars. When widget.js
 * changes how something is drawn, change it here too.
 *
 * Differences, all forced by the medium: St's background-image becomes CSS
 * background-image, Theme.masked becomes a CSS mask, and the theme is built
 * at its native size and scaled as one with a transform. reflect is not drawn,
 * as in the extension.
 */

const FORMAT_FIELDS = new Set(['title', 'artist', 'album', 'genre', 'track',
    'year', 'length', 'position', 'player']);

function cssColour(hex) {
    if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{8}$/.test(hex))
        return 'rgba(255,255,255,1)';
    const [r, g, b, a] = [1, 3, 5, 7].map(i => parseInt(hex.slice(i, i + 2), 16));
    return `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
}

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

const loadedFonts = new Map();

/** Fetch a theme: its theme.json, and any font it brings with it. */
export async function loadTheme(base) {
    const response = await fetch(`${base}/theme.json`);
    if (!response.ok)
        throw new Error(`${base}/theme.json: ${response.status}`);
    const theme = await response.json();
    theme.base = base;
    for (const font of theme.fonts || []) {
        if (!font.bundled || !font.file)
            continue;
        const url = `${base}/${font.file}`;
        if (!loadedFonts.has(url)) {
            const face = new FontFace(font.family, `url("${encodeURI(url)}")`);
            loadedFonts.set(url, face.load().then(f => document.fonts.add(f)).catch(() => {}));
        }
        await loadedFonts.get(url);
    }
    return theme;
}

export class PlatterWidget {
    /** onAction(name) for previous/play_pause/next/mute/quit; onSeek(fraction). */
    constructor(theme, {onAction = () => {}, onSeek = () => {}} = {}) {
        this._theme = theme;
        this._onAction = onAction;
        this._onSeek = onSeek;
        this._texts = [];
        this._artwork = [];
        this._seekbars = [];
        this._buttons = [];
        this._children = [];
        this._playing = false;

        this.element = document.createElement('div');
        this.element.className = 'platter-widget';
        Object.assign(this.element.style, {
            position: 'absolute', left: '0', top: '0',
            width: `${theme.canvas.width}px`, height: `${theme.canvas.height}px`,
            transformOrigin: '0 0',
        });
        for (const layer of theme.layers) {
            try {
                this._build(layer);
            } catch (e) {
                console.warn(`Platter: could not build a ${layer.type} layer`, e);
            }
        }
    }

    get width() { return this._theme.canvas.width; }
    get height() { return this._theme.canvas.height; }

    _url(name) {
        return name ? `${this._theme.base}/${encodeURI(name)}` : null;
    }

    _background(el, name, size = 'contain') {
        const url = this._url(name);
        el.style.backgroundImage = url ? `url("${url}")` : 'none';
        el.style.backgroundSize = size;
        el.style.backgroundRepeat = 'no-repeat';
        el.style.backgroundPosition = 'center';
    }

    _mask(el, name) {
        const url = this._url(name);
        if (!url)
            return;
        for (const p of ['maskImage', 'webkitMaskImage'])
            el.style[p] = `url("${url}")`;
        for (const p of ['maskSize', 'webkitMaskSize'])
            el.style[p] = '100% 100%';
        for (const p of ['maskRepeat', 'webkitMaskRepeat'])
            el.style[p] = 'no-repeat';
    }

    _place(el, layer, tag = el) {
        Object.assign(el.style, {position: 'absolute', left: `${layer.x}px`, top: `${layer.y}px`});
        if (layer.width)
            el.style.width = `${layer.width}px`;
        if (layer.height)
            el.style.height = `${layer.height}px`;
        if (layer.rotate)
            el.style.transform = `rotate(${layer.rotate}deg)`;
        tag._visibleWhen = layer.visible || 'always';
        this._children.push(tag);
        this.element.appendChild(el);
        return el;
    }

    _build(layer) {
        switch (layer.type) {
        case 'image': {
            const el = document.createElement('div');
            this._background(el, layer.src);
            if (layer.round)
                el.style.borderRadius = `${layer.round}px`;
            if (layer.mask)
                this._mask(el, layer.mask);
            if (typeof layer.opacity === 'number')
                el.style.opacity = layer.opacity;
            this._place(el, layer);
            break;
        }
        case 'artwork': {
            const el = document.createElement('div');
            el.className = 'platter-artwork';
            if (layer.round)
                el.style.borderRadius = `${layer.round}px`;
            if (layer.mask)
                this._mask(el, layer.mask);
            this._place(el, layer);
            this._artwork.push(el);
            break;
        }
        case 'text': {
            const el = document.createElement('div');
            const f = layer.font || {};
            Object.assign(el.style, {
                fontFamily: f.family ? `"${f.family}", Cantarell, sans-serif` : '',
                fontSize: f.size ? `${f.size}pt` : '',
                fontWeight: f.weight === 'bold' ? 'bold' : 'normal',
                fontStyle: f.style && f.style !== 'normal' ? 'italic' : 'normal',
                color: cssColour(layer.color),
                textAlign: layer.align || 'left',
                whiteSpace: layer.wrap ? 'normal' : 'pre',
                lineHeight: 'normal',
                overflow: 'hidden',
                textOverflow: layer.overflow?.mode?.startsWith('ellipsize') ? 'ellipsis' : 'clip',
            });
            if (layer.shadow)
                el.style.textShadow = `${layer.shadow.dx || 0}px ${layer.shadow.dy || 0}px 0 ${cssColour(layer.shadow.color)}`;
            this._place(el, layer);
            el._bind = layer.bind;
            el._format = typeof layer.format === 'string' ? layer.format : null;
            el._maxchars = layer.overflow?.maxchars ?? 0;
            this._texts.push(el);
            break;
        }
        case 'seekbar':
            this._buildSeekbar(layer);
            break;
        case 'button': {
            const el = document.createElement('button');
            el.type = 'button';
            el.className = 'platter-button';
            // Nothing of the browser's own button may show, wherever it is drawn.
            Object.assign(el.style, {border: '0', padding: '0', margin: '0', backgroundColor: 'transparent', appearance: 'none'});
            el.setAttribute('aria-label', {previous: 'Previous', play_pause: 'Play or pause',
                next: 'Next', mute: 'Mute', quit: 'Quit'}[layer.action] || layer.action);
            el._states = layer.states || {};
            el._action = layer.action;
            el._hover = el._pressed = false;
            el.addEventListener('pointerenter', () => { el._hover = true; this._paintButton(el); });
            el.addEventListener('pointerleave', () => { el._hover = el._pressed = false; this._paintButton(el); });
            el.addEventListener('pointerdown', (e) => { e.stopPropagation(); el._pressed = true; this._paintButton(el); });
            el.addEventListener('pointerup', () => { el._pressed = false; this._paintButton(el); });
            el.addEventListener('click', () => this._onAction(layer.action));
            this._place(el, layer);
            this._paintButton(el);
            this._buttons.push(el);
            break;
        }
        case 'rating': {
            // width/height/spacing are per star, as in widget.js.
            const group = document.createElement('div');
            const vertical = layer.direction === 'vertical';
            Object.assign(group.style, {
                position: 'absolute', left: `${layer.x}px`, top: `${layer.y}px`, display: 'flex',
                flexDirection: vertical ? 'column' : 'row', gap: `${Math.round(layer.spacing || 0)}px`,
            });
            group._visibleWhen = layer.visible || 'always';
            this._children.push(group);
            this.element.appendChild(group);
            const stars = [];
            for (let i = 0; i < 5; i++) {
                const star = document.createElement('div');
                Object.assign(star.style, {width: `${layer.width}px`, height: `${layer.height}px`, flex: 'none'});
                group.appendChild(star);
                stars.push(star);
            }
            this._rating = {stars, full: layer.star, empty: layer.empty};
            break;
        }
        }
    }

    _buildSeekbar(layer) {
        const w = layer.width, h = layer.height;
        const vertical = (layer.orientation ??
            (layer.width > layer.height ? 'horizontal' : 'vertical')) === 'vertical';

        const group = document.createElement('div');
        const back = document.createElement('div');
        Object.assign(back.style, {position: 'absolute', left: '0', top: '0', width: `${w}px`, height: `${h}px`});
        this._background(back, layer.back);
        group.appendChild(back);

        const clip = document.createElement('div');
        Object.assign(clip.style, {position: 'absolute', left: '0', top: '0', overflow: 'hidden',
            width: vertical ? `${w}px` : '0px', height: vertical ? '0px' : `${h}px`});
        const fill = document.createElement('div');
        Object.assign(fill.style, {position: 'absolute', left: '0', top: '0', width: `${w}px`, height: `${h}px`});
        this._background(fill, layer.fill);
        clip.appendChild(fill);
        group.appendChild(clip);

        let thumb = null;
        const t = layer.thumb;
        const slice = {top: 0, right: 0, bottom: 0, left: 0, ...t?.slice};
        for (const side in slice)
            slice[side] = slice[side] || 0;
        if (t?.src) {
            thumb = document.createElement('div');
            thumb._w = t.width || 0;
            thumb._h = t.height || 0;
            Object.assign(thumb.style, {position: 'absolute', width: `${thumb._w}px`, height: `${thumb._h}px`});
            this._background(thumb, t.src);
            group.appendChild(thumb);
        }

        const GRIP = 12;
        const tw = thumb?._w ?? 0, th = thumb?._h ?? 0;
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
        const hit = document.createElement('div');
        hit.className = 'platter-seek';
        Object.assign(hit.style, {position: 'absolute', left: `${x0}px`, top: `${y0}px`,
            width: `${x1 - x0}px`, height: `${y1 - y0}px`, cursor: 'pointer'});
        group.appendChild(hit);

        this._place(group, {...layer, width: w, height: h});

        const bar = {vertical, w, h, clip, fill, thumb, slice, value: 0, dragging: false};
        this._seekbars.push(bar);

        const fractionAt = (event) => {
            const r = hit.getBoundingClientRect();
            const k = r.width / (x1 - x0) || 1;
            const lx = (event.clientX - r.left) / k, ly = (event.clientY - r.top) / k;
            const f = vertical ? (h - (ly + y0)) / h : (lx + x0) / w;
            return Math.min(1, Math.max(0, f));
        };
        hit.addEventListener('pointerdown', (e) => {
            if (e.button !== 0)
                return;
            e.stopPropagation();
            e.preventDefault();
            bar.dragging = true;
            hit.setPointerCapture(e.pointerId);
            this._showSeek(bar, fractionAt(e));
        });
        hit.addEventListener('pointermove', (e) => {
            if (bar.dragging)
                this._showSeek(bar, fractionAt(e));
        });
        hit.addEventListener('pointerup', (e) => {
            if (!bar.dragging)
                return;
            bar.dragging = false;
            const f = fractionAt(e);
            this._showSeek(bar, f);
            this._onSeek(f);
        });
        this._showSeek(bar, 0);
    }

    _showSeek(bar, fraction) {
        const {vertical, w, h, clip, fill, thumb, slice} = bar;
        bar.value = fraction;
        if (vertical) {
            const fh = Math.round(h * fraction);
            clip.style.top = `${h - fh}px`;
            clip.style.height = `${fh}px`;
            fill.style.top = `${-(h - fh)}px`;
        } else {
            clip.style.width = `${Math.round(w * fraction)}px`;
        }
        if (!thumb)
            return;
        if (vertical) {
            const travel = h - thumb._h - slice.bottom - slice.top;
            thumb.style.left = `${slice.left}px`;
            thumb.style.top = `${Math.round(slice.top + travel - fraction * travel)}px`;
        } else {
            const travel = w - slice.right - thumb._w - slice.left;
            thumb.style.left = `${Math.round(slice.left + fraction * travel)}px`;
            thumb.style.top = `${slice.top}px`;
        }
    }

    _paintButton(button) {
        const def = button._states.default || {};
        const playing = button._action === 'play_pause' && this._playing
            ? button._states.playing : null;
        const pick = field => (playing && playing[field]) || def[field];
        const name = (button._pressed && pick('pressed')) ? pick('pressed')
            : (button._hover && pick('hover')) ? pick('hover') : pick('normal');
        this._background(button, name);
    }

    /** Point the widget at a track, as widget.js update() does. */
    update(track, progress) {
        const wasPlaying = this._playing;
        this._playing = track.status === 'Playing';

        for (const el of this._children) {
            const when = el._visibleWhen ?? 'always';
            const shown = when === 'always' || (when === 'playing' && this._playing) ||
                (when === 'stopped' && !this._playing);
            el.style.visibility = shown ? '' : 'hidden';
        }

        for (const label of this._texts) {
            let value = label._format ? fillFormat(label._format, track) : track[label._bind] ?? '';
            if (label._maxchars && value.length > label._maxchars)
                value = `${value.slice(0, label._maxchars)}…`;
            if (label.textContent !== value)
                label.textContent = value;
        }

        const artKey = [track.artUrl, track.title, track.artist, track.album].join('\n');
        for (const el of this._artwork) {
            if (el._artKey === artKey)
                continue;
            el._artKey = artKey;
            if (track.artUrl) {
                el.style.backgroundImage = `url("${track.artUrl}")`;
                el.style.backgroundSize = 'cover';
                el.style.backgroundPosition = 'center';
                el.style.backgroundColor = 'transparent';
            } else {
                el.style.backgroundImage = 'none';
                el.style.backgroundColor = '';
            }
        }

        for (const bar of this._seekbars) {
            if (!bar.dragging)
                this._showSeek(bar, progress || 0);
        }

        if (this._playing !== wasPlaying || wasPlaying === undefined) {
            for (const button of this._buttons)
                this._paintButton(button);
        }

        if (this._rating) {
            const {stars, full, empty} = this._rating;
            const filled = Math.max(0, Math.min(5, track.rating || 0));
            if (filled !== this._rating.shown) {
                this._rating.shown = filled;
                stars.forEach((el, i) => this._background(el, i < filled ? full : empty));
            }
        }
    }
}
