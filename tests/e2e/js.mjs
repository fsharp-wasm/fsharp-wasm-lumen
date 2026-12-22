// End-to-end: the JS version of Lumen (/js/) as GitHub Pages serves it — what build/site.mjs makes, below a path (/fsharp-wasm-lumen/), as the repository's project page is.
// What a search engine or a link preview reads from the HTML before any script runs, what a keyboard and a screen reader find, and the game behind the real page.
//   node build/site.mjs && node tests/e2e/js.mjs
import { launch, checker } from '../../lib/runtime/tests/e2e/lib.mjs';
import { openSite } from './site.mjs';
import { checkDocument } from './document.mjs';

const { server, base, site } = await openSite();
const { check, failures } = checker();
const { browser, page, errors } = await launch();
const requests = [];
page.on('request', (r) => requests.push(r.url()));
const home = `${site}js/`;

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
  await checkDocument(page, check, { address: home, site, path: 'js/', name: 'Lumen (JS version)' });
  const edition = await page.request.get(home).then((r) => r.text());
  check('the page says it is the JS version, and the way to the other one is a link that leads there',
    /<p class="edition"><strong>JS version<\/strong> <a href="\.\.\/">WasmGC scene graph version<\/a><\/p>/.test(edition) && (await page.request.get(`${site}`)).ok() && /WasmGC scene graph version/.test(await (await page.request.get(site)).text()));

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
