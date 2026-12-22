// End-to-end: the page of Lumen as GitHub Pages serves it — what build/site.mjs makes, below a path (/fsharp-wasm-lumen/), as the repository's project page is.
// What a search engine or a link preview reads from the HTML before any script runs, what a keyboard and a screen reader find, and the game behind the real page.
//   node build/site.mjs && node tests/e2e/page.mjs
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve, launch, checker } from '../../lib/runtime/tests/e2e/lib.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const prefix = '/fsharp-wasm-lumen';
const served = `${root}dist/pages-e2e`;
rmSync(served, { recursive: true, force: true });
mkdirSync(`${served}${prefix}`, { recursive: true });
cpSync(`${root}dist/site`, `${served}${prefix}`, { recursive: true });

const { server, base } = await serve(served);
const { check, failures } = checker();
const { browser, page, errors } = await launch();
const requests = [];
page.on('request', (r) => requests.push(r.url()));
const home = `${base}${prefix}/`;

const frames = (n) => page.evaluate((n) => new Promise((done) => { let k = 0; const tick = () => (++k >= n ? done() : requestAnimationFrame(tick)); tick(); }), n);
const phase = () => page.evaluate(() => Number(document.body.dataset.phase));
const text = (selector) => page.locator(selector).innerText();

// contrast of the text of an element against what is behind it (WCAG 2.x: 4.5 for text, 3 for the parts of a control)
const contrast = (selector) => page.evaluate((selector) => {
  const rgb = (c) => { const m = c.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
  const lum = ({ r, g, b }) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const el = document.querySelector(selector);
  let back = { r: 255, g: 255, b: 255, a: 1 };
  for (let n = el; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.a > 0) { back = c; break; } }
  const fore = rgb(getComputedStyle(el).color);
  const [a, b] = [lum(fore), lum(back)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}, selector);

try {
  // ── what is in the HTML: a crawler that runs no script, a link preview ────────────────────────
  const html = await (await page.request.get(home)).text();
  const meta = (attr, name) => html.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`))?.[1];
  const head = html.match(/<head[^>]*>([\s\S]*?)<\/head>/)[1];
  check('the content security policy is the first element of <head> (a <meta>: Pages sends no headers)', /^\s*<meta http-equiv="Content-Security-Policy"/.test(head) && !/'unsafe-inline'|'unsafe-eval'/.test(head));
  check('a language, a title and one h1 in the HTML', /<html lang="en">/.test(html) && /<title>[^<]{20,70}<\/title>/.test(html) && (html.match(/<h1[ >]/g) ?? []).length === 1);
  const description = meta('name', 'description') ?? '';
  check(`a description of a length a result can show (${description.length} characters)`, description.length >= 70 && description.length <= 160);
  const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? '';
  check('a canonical address: absolute, https, the page of the repository', /^https:\/\/[^/]+\/fsharp-wasm-lumen\/$/.test(canonical), canonical);
  check('the Open Graph and Twitter tags are there and agree with it',
    meta('property', 'og:url') === canonical && meta('property', 'og:title') && meta('property', 'og:description') && meta('property', 'og:type') === 'website' &&
    meta('property', 'og:image') === `${canonical}card.png` && meta('property', 'og:image:alt') && meta('name', 'twitter:card') === 'summary_large_image');
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? 'null');
  check('structured data: a VideoGame (JSON-LD) that names the page, the picture and the licence', ld?.['@type'] === 'VideoGame' && ld.name === 'Lumen' && ld.url === canonical && ld.image === `${canonical}card.png` && /apache/.test(ld.license) && ld.isAccessibleForFree === true, JSON.stringify(ld));
  check('the text a reader needs is in the HTML, not made by the script: how to play, what it needs', /Play Lumen/.test(html) && /WebAssembly GC/.test(html) && /<noscript>/.test(html) && /<kbd>Space<\/kbd>/.test(html));
  check('no figure of the text was left unfilled', !/\{\{/.test(html) && /\d+ lines/.test(html) && /[\d,]+ bytes/.test(html));
  const card = Buffer.from(await (await page.request.get(`${home}card.png`)).body());
  check('the preview picture is there and is 1200 x 630', card.subarray(1, 4).toString() === 'PNG' && card.readUInt32BE(16) === 1200 && card.readUInt32BE(20) === 630);
  check('the icon is there', (await page.request.get(`${home}favicon.svg`)).ok());

  // ── a visitor without scripts ─────────────────────────────────────────────────────────────────
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const bare = await plain.newPage();
  await bare.goto(home);
  check('without scripts the page says what it needs, and still reads', /needs JavaScript/.test(await bare.locator('.stage').textContent()) && !(await bare.locator('#card').isVisible()) && (await bare.locator('h1').textContent()) === 'Lumen' && /breakout/.test(await bare.locator('.about').innerText()));
  await plain.close();

  // ── the page, with its game ───────────────────────────────────────────────────────────────────
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(home);
  await page.waitForFunction(() => document.body.dataset.phase === '0', null, { timeout: 30000 });
  await frames(3);
  check('the module loads below a path, and the game waits for a serve', (await phase()) === 0 && (await text('#score')) === '0' && (await text('#level')) === 'Level 1');
  check('nothing was asked of another host', requests.every((u) => u.startsWith(base) || u.startsWith('data:')), requests.filter((u) => !u.startsWith(base)).join(' '));

  const tree = await page.locator('body').ariaSnapshot();
  check('a screen reader finds a main region, one heading of level 1, the facts as a list, and a Serve button', /- main:/.test(tree) && /- heading "Lumen" \[level=1\]/.test(tree) && /- button "Serve"/.test(tree) && /- term: Score/.test(tree) && /- term: Best/.test(tree), tree.slice(0, 400));
  check('the court says what it is and how it is played', /Move the paddle/.test(await page.locator('#court').getAttribute('aria-label')) && (await page.locator('#court').getAttribute('role')) === 'img');
  check('the lives are text for a screen reader', (await page.locator('#lives').getAttribute('aria-label')) === '3 lives');

  // the game behind the page: the paddle under the pointer, Space with no button in focus serves, the ball takes a brick
  const court = await page.locator('#court').boundingBox();
  await page.mouse.move(court.x + court.width / 2, court.y + court.height / 2);
  await frames(3);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.body.dataset.phase === '2', null, { timeout: 3000 }).catch(() => undefined);
  check('Space serves: the game is on, the card is gone and the lives are lit, and the page says which court', (await phase()) === 2 && !(await page.locator('#card').isVisible()) && (await page.locator('#lives i[data-on]').count()) === 3 && /^Level 1, Kindling\. 3 lives\.$/.test(await text('#status')), `${await phase()} ${await text('#status')}`);
  await page.waitForFunction(() => document.getElementById('score').textContent !== '0', null, { timeout: 10000 }).catch(() => undefined);
  check('the score is text that counts: the first brick is a hundred', (await text('#score')) === '100', await text('#score'));
  check('the best score follows it, and is kept on this device', (await text('#best')) === '100' && (await page.evaluate(() => localStorage.getItem('lumen-best'))) === '100');
  check('the score is not read out as it counts', !/100/.test(await text('#status')));

  // the keyboard reaches the button of the card, shows where it is, and Enter on it serves
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.phase === '0', null, { timeout: 30000 });
  check('the next visit shows the best score of this one', (await text('#best')) === '100');
  await page.mouse.move(court.x + court.width / 2, court.y + court.height / 2);
  let focused = '';
  for (let i = 0; i < 12 && focused !== 'serve'; i++) { await page.keyboard.press('Tab'); focused = await page.evaluate(() => document.activeElement?.id ?? ''); }
  check('Tab reaches the Serve button', focused === 'serve');
  const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return [s.outlineStyle, parseFloat(s.outlineWidth)]; });
  check('and it shows where the focus is (a ring of 2 px or more)', ring[0] !== 'none' && ring[1] >= 2, JSON.stringify(ring));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.body.dataset.phase === '2', null, { timeout: 3000 }).catch(() => undefined);
  check('Enter on the button serves', (await phase()) === 2 && /^Level 1, Kindling\. 3 lives\.$/.test(await text('#status')), `${await phase()} ${await text('#status')}`);
  // a ball that is not caught: the phases are said together with what waits after them
  await page.mouse.move(court.x + 20, court.y + court.height / 2);
  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => document.body.dataset.phase === '1', null, { timeout: 15000 }).catch(() => undefined);
  await page.keyboard.up('ArrowLeft');
  check('a lost ball is said with what comes next', (await phase()) === 1 && /^Ball lost\. 2 lives left\. Press Space/.test(await text('#status')) && (await page.locator('#hint').isVisible()) && (await page.locator('#lives i[data-on]').count()) === 2, `${await phase()} ${await text('#status')}`);
  check('the lives on the page are two, and say so', (await page.locator('#lives').getAttribute('aria-label')) === '2 lives');

  // ── to read ───────────────────────────────────────────────────────────────────────────────────
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.phase === '0', null, { timeout: 30000 });
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    const rows = [['#card-text', 4.5], ['.hud dt', 4.5], ['#best', 4.5], ['#serve', 4.5], ['.about p', 4.5], ['.about a', 4.5], ['.about h2', 4.5], ['.about kbd', 4.5]];
    const failing = [];
    for (const [selector, minimum] of rows) { const c = await contrast(selector); if (c < minimum) failing.push(`${selector} ${c.toFixed(2)}`); }
    check(`text contrast is at least 4.5 : 1 (${scheme} scheme)`, failing.length === 0, failing.join(', '));
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await frames(2);
  check('at 320 px (the width of a page zoomed to 400 %) nothing scrolls sideways', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  check('the text is below the game: the page scrolls', await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight * 1.5));
  const arrows = await page.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); return new Promise((done) => requestAnimationFrame(() => { const ev = new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true }); document.body.dispatchEvent(ev); done(ev.defaultPrevented); })); });
  check('down at the text, Space scrolls the page: the game does not take it', arrows === false);

  // ── the module does not load ──────────────────────────────────────────────────────────────────
  const broken = await browser.newPage();
  await broken.route('**/lumen.wasm', (route) => route.fulfill({ status: 404, body: 'gone' }));
  await broken.goto(home);
  await broken.waitForFunction(() => document.body.dataset.phase === '-2', null, { timeout: 10000 });
  check('a module that does not load is said so on the page, with what the game needs', /stayed dark/.test(await broken.locator('#card-title').innerText()) && /WebAssembly GC/.test(await broken.locator('#card-text').innerText()) && /could not start/.test(await broken.locator('#status').innerText()));
  await broken.close();
} finally {
  const unexpected = errors.filter((e) => !/404/.test(e));
  check('no error and no blocked request on the page', unexpected.length === 0, unexpected.join(' | '));
  await browser.close();
  server.close();
}
process.exit(failures() ? 1 : 0);
