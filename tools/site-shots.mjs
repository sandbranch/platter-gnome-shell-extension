// Draw every bundled theme with the website's own port of the widget, onto a
// transparent background, holding one of the site's freely licensed tracks.
// The themes' own screenshots show their authors' music, whose covers we may
// not publish; these are what the website's gallery shows instead.
//
//   tools/make-site _site
//   python3 -m http.server 8799 -d _site &
//   NODE_PATH=/path/to/node_modules node tools/site-shots.mjs http://127.0.0.1:8799/ OUTDIR
//
// Needs playwright-core and a Chrome or Chromium (CHROME, default
// /usr/bin/google-chrome). Writes OUTDIR/<id>.png at twice the theme's size, or larger for small ones.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright-core');  // require() honours NODE_PATH

const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 2 })).newPage();
await page.goto(new URL('assets/music/CREDITS.md', base).href);
const themes = await (await fetch(new URL('themes/index.json', base))).json();
const tracks = await (await fetch(new URL('assets/music/tracks.json', base))).json();
let i = 0;
for (const { id } of themes) {
    const t = tracks[i++ % tracks.length];
    await page.setContent('<body style="margin:0;background:transparent"></body>');
    await page.evaluate(async ({ base, id, t }) => {
        const { loadTheme, PlatterWidget } = await import(new URL('assets/platter-widget.js', base).href);
        const theme = await loadTheme(new URL(`themes/${id}`, base).href);
        const w = new PlatterWidget(theme);
        w.element.id = 'shot';
        // Small themes are drawn larger, so every picture is at least 480px on its long side.
        w.element.style.zoom = Math.max(1, 240 / Math.max(w.width, w.height));
        document.body.append(w.element);
        w.update({
            title: t.title, artist: t.artist, album: t.album, genre: t.genre, year: t.year,
            track: String(t.number), player: 'Rhythmbox', position: '1:12', length: '4:14',
            artUrl: new URL(`assets/music/${t.art}`, base).href, rating: t.rating, status: 'Playing',
        }, 0.28);
        await Promise.all([...document.images].map(im => im.decode().catch(() => {})));
        await document.fonts.ready;
        await new Promise(r => setTimeout(r, 700));
    }, { base, id, t });
    await page.locator('#shot').screenshot({ path: `${out}/${id}.png`, omitBackground: true });
}
await browser.close();
