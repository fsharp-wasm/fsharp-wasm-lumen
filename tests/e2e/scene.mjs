// End-to-end: the WasmGC scene graph version of Lumen (the root of the site) as the page holds it.  dist/site (LumenApp.wasm + the page) runs below the path of the project page in a
// real Chromium (WebAssembly GC) behind the runtime of the platform (boot.js, gfx.js): the scene graph draws the court, the shell takes the events, the module plays and stores.
// tests/Lumen.Tests judges the rules without a screen; this is the proof that the pointer, the keys, the sound and the best score arrive in the module, that the drawing is on the
// canvas, that the page says what the canvas cannot, and what a crawler or a link preview finds in its HTML.
//   bash build/compile.sh game/Lumen.Browser dist/scene && node build/site.mjs --no-card && node tests/e2e/scene.mjs
import { launch, checker } from '../../lib/runtime/tests/e2e/lib.mjs';
import { openSite } from './site.mjs';
import { checkDocument } from './document.mjs';

const { server, base, site } = await openSite();
const { check, failures } = checker();
// the sound is judged by what reaches the audio context, which a headless page may start only when it is allowed to without a gesture
const { browser, page, errors } = await launch(['--autoplay-policy=no-user-gesture-required']);
const home = site;

const requests = [];
page.on('request', (r) => requests.push(r.url()));
// the numbers the module exports are in the instance, which the page keeps to itself: take it at the one place it is made
await page.addInitScript(() => {
  const real = WebAssembly.instantiateStreaming.bind(WebAssembly);
  WebAssembly.instantiateStreaming = async (...args) => { const made = await real(...args); window.lumen = made.instance.exports; return made; };
});

const phase = () => page.evaluate(() => window.lumen.phase());
const game = () => page.evaluate(() => { const e = window.lumen; return { phase: e.phase(), score: e.score(), best: e.best(), level: e.level(), lives: e.lives(), bricks: e.bricks(), paddleX: e.paddleX(), ballX: e.ballX(), ballY: e.ballY() }; });
const text = (selector) => page.locator(selector).innerText();
const frames = (n) => page.evaluate((n) => new Promise((done) => { let k = 0; const tick = () => (++k >= n ? done() : requestAnimationFrame(tick)); requestAnimationFrame(tick); }), n);
const until = (what, timeout = 5000) => page.waitForFunction(what, null, { timeout }).then(() => true, () => false);
const open = async (width, height) => {
  await page.setViewportSize({ width, height });
  await page.goto(home);
  if (!(await until(() => document.body.dataset.phase === '0', 30000))) throw new Error(`the module did not start: phase ${await page.evaluate(() => document.body.dataset.phase)} ${errors.join(' | ')}`);
  await frames(3);
};
const courtBox = () => page.locator('#court').boundingBox();
// a key as the module's canvas gets it, and whether the page took it from the browser
const key = (type, k, extra = {}) => page.evaluate(([type, k, extra]) => {
  const ev = new KeyboardEvent(type, { key: k, code: k === ' ' ? 'Space' : k, bubbles: true, cancelable: true, ...extra });
  document.getElementById('court').dispatchEvent(ev);
  return ev.defaultPrevented;
}, [type, k, extra]);
// the picture: how many different colours the canvas shows, and a fingerprint of it (a canvas has no DOM to read)
const picture = () => page.evaluate(() => {
  const c = document.getElementById('court'), g = c.getContext('2d');
  if (!g) return null;
  const d = g.getImageData(0, 0, c.width, c.height).data, seen = new Set();
  let h = 2166136261;
  for (let i = 0; i < d.length; i += 4) { const v = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; seen.add(v); h = Math.imul(h ^ v, 16777619); }
  return { colours: seen.size, hash: h >>> 0, width: c.width, height: c.height };
});
// contrast of the text of an element against what is behind it (WCAG 2.x)
const contrast = (selector) => page.evaluate((selector) => {
  const rgb = (c) => { const m = c.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
  const lum = ({ r, g, b }) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const el = document.querySelector(selector);
  let back = { r: 255, g: 255, b: 255, a: 1 };
  for (let n = el; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.a > 0) { back = c; break; } }
  const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(back)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}, selector);
// a player that keeps the paddle under the ball with the arrow keys, from inside the page (so that it is as quick as the display)
const startBot = () => page.evaluate(() => {
  const e = window.lumen, canvas = document.getElementById('court'), held = new Set();
  const send = (type, k) => canvas.dispatchEvent(new KeyboardEvent(type, { key: k, code: k, bubbles: true, cancelable: true }));
  const want = (k, on) => { if (on && !held.has(k)) { held.add(k); send('keydown', k); } else if (!on && held.has(k)) { held.delete(k); send('keyup', k); } };
  const tick = () => {
    if (window.botDone) { want('ArrowLeft', false); want('ArrowRight', false); return; }
    const dx = e.ballX() - (e.paddleX() + 58);
    want('ArrowLeft', dx < -10);
    want('ArrowRight', dx > 10);
    requestAnimationFrame(tick);
  };
  window.botDone = false;
  requestAnimationFrame(tick);
});
const stopBot = () => page.evaluate(() => { window.botDone = true; });

try {
  // ── what is in the HTML: a crawler that runs no script, a link preview ────────────────────────
  await checkDocument(page, check, { address: home, site, path: '', name: 'Lumen' });
  const html = await (await page.request.get(home)).text();
  check('the page says it is the WasmGC scene graph version, and the way to the JS version is a link that leads there',
    /<p class="edition"><strong>WasmGC scene graph version<\/strong> <a href="js\/">JS version<\/a><\/p>/.test(html) && (await page.request.get(`${home}js/`)).ok() && /<strong>JS version<\/strong>/.test(await (await page.request.get(`${home}js/`)).text()));

  // ── the module and the page ────────────────────────────────────────────────────────────────
  await open(480, 900);
  const first = await game();
  check('the module loads below a path, and the game waits for a serve', first.phase === 0 && first.bricks === 24 && first.lives === 3 && first.score === 0 && first.level === 1, JSON.stringify(first));
  check('nothing was asked of another host', requests.every((u) => u.startsWith(base) || u.startsWith('data:')), requests.filter((u) => !u.startsWith(base)).join(' '));
  check('a screen reader is told what to do with the court: the title, and the facts as a list', (await text('#status')) === 'Lumen. Click the court or press Space to start.' && (await text('#facts')).replace(/\s+/g, ' ').trim() === 'Score 0 Best 0 Level 1, Kindling Lives 3', await text('#status'));
  const tree = await page.locator('body').ariaSnapshot();
  check('and finds a main region, one heading of level 1 and the court as an application', /- main:/.test(tree) && /- heading "Lumen" \[level=1\]/.test(tree) && /Move the paddle/.test(await page.locator('#court').getAttribute('aria-label')) && (await page.locator('#court').getAttribute('role')) === 'application', tree.slice(0, 400));
  check('the canvas has the focus, so that the keys are the game\'s from the first moment', await page.evaluate(() => document.activeElement?.id === 'court'));

  // ── the drawing ─────────────────────────────────────────────────────────────────────────────
  const title = await picture();
  const box = await courtBox();
  check('the court is drawn by the scene graph: the canvas shows many colours, at the density of the display', title !== null && title.colours > 8 && Math.abs(title.width - box.width * (await page.evaluate(() => devicePixelRatio))) <= 1, JSON.stringify([title, box]));

  // ── the keys and the wheel belong to the browser unless the game takes them ─────────────────
  check('Space, Enter, the arrows and A/D are the game\'s: the page does not scroll for them', (await Promise.all([' ', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'a', 'd'].map((k) => key('keydown', k)))).every((taken) => taken === true));
  await key('keyup', ' '); await key('keyup', 'ArrowLeft'); await key('keyup', 'ArrowRight'); await key('keyup', 'a'); await key('keyup', 'd'); await key('keyup', 'Enter'); await key('keyup', 'ArrowUp');
  await page.evaluate(() => window.lumen.onBlur?.());
  check('Tab and a shortcut are the browser\'s (no keyboard trap)', (await key('keydown', 'Tab')) === false && (await key('keydown', 'd', { ctrlKey: true })) === false);
  await page.keyboard.press('Tab');
  check('Tab moves the focus out of the canvas', await page.evaluate(() => document.activeElement?.id !== 'court'));
  await page.evaluate(() => document.getElementById('court').focus({ preventScroll: true }));
  const wheel = await page.evaluate(() => { const ev = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }); document.getElementById('court').dispatchEvent(ev); return ev.defaultPrevented; });
  check('the wheel is the page\'s: it is not taken', wheel === false);
  await page.mouse.move(box.x + box.width / 2, box.y + 40);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(250);
  check('and it scrolls the page, with the pointer on the court', await page.evaluate(() => scrollY) > 0, String(await page.evaluate(() => scrollY)));
  await page.evaluate(() => scrollTo(0, 0));
  await frames(2);

  // ── the pointer and the keys move the paddle ─────────────────────────────────────────────────
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  await frames(6);
  const left = (await game()).paddleX;
  await page.mouse.move(box.x + box.width - 30, box.y + box.height / 2);
  await frames(30);
  const right = (await game()).paddleX;
  check('the pointer holds the paddle: it goes where the pointer goes, and stays on the court', right > left + 100 && left >= 0 && right <= 480, `${left} → ${right}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await frames(30);
  const centre = (await game()).paddleX;
  for (const [name, k, sign] of [['the right arrow', 'ArrowRight', 1], ['D', 'd', 1], ['the left arrow', 'ArrowLeft', -1], ['A', 'a', -1]]) {
    const before = (await game()).paddleX;
    await page.keyboard.down(k);
    await page.waitForTimeout(250);
    const during = (await game()).paddleX;
    await page.keyboard.up(k);
    await frames(3);
    const after = (await game()).paddleX;
    await frames(10);
    check(`${name} moves the paddle, and letting go stops it`, (during - before) * sign > 20 && Math.abs((await game()).paddleX - after) < 0.5, JSON.stringify([before, during, after]));
  }
  void centre;
  // a key that is held while the focus goes: the key up never comes, and the paddle must not run on
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(150);
  const moving = (await game()).paddleX;
  await page.evaluate(() => document.getElementById('court').blur());
  await frames(4);
  const blurred = (await game()).paddleX;
  await page.waitForTimeout(300);
  check('a canvas that loses the focus lets go of the keys', (await game()).paddleX === blurred && blurred >= moving, JSON.stringify([moving, blurred, (await game()).paddleX]));
  await page.keyboard.up('ArrowRight');
  await page.evaluate(() => document.getElementById('court').focus({ preventScroll: true }));

  // ── a serve, five ways ───────────────────────────────────────────────────────────────────────
  for (const k of ['Space', 'Enter', 'ArrowUp']) {
    await open(480, 900);
    await page.keyboard.press(k);
    const ok = await until(() => window.lumen.phase() === 2);
    check(`${k} serves: the game is on`, ok && /^Level 1, Kindling\. 3 lives\.$/.test(await text('#status')), `${await phase()} ${await text('#status')}`);
  }
  await open(480, 900);
  const serve = await page.evaluate(() => [window.lumen.serveX(), window.lumen.serveY()]);
  const at = await courtBox();
  check('the card of the title has a Serve button, which the module can tell the place of', serve[0] > 0 && serve[1] > 0 && serve[0] < at.width && serve[1] < at.height, JSON.stringify(serve));
  await page.mouse.click(at.x + serve[0], at.y + serve[1]);
  check('a click on it serves', await until(() => window.lumen.phase() === 2), `phase ${await phase()}`);
  const playing = await picture();
  check('the picture changed: the card is gone, the court and the ball are there', playing !== null && playing.hash !== title.hash, JSON.stringify([title, playing]));
  check('the sound asked for the serve reaches the audio context', await until(() => window.lumen.tonesAsked() > 0) && await until(() => window.lumen.tonesSounded() > 0), JSON.stringify(await page.evaluate(() => [window.lumen.tonesAsked(), window.lumen.tonesSounded()])));

  // ── a game: the bot takes the first bricks ───────────────────────────────────────────────────
  await startBot();
  const scored = await until(() => window.lumen.score() >= 300, 40000);
  const stats = await game();
  check('the ball takes bricks: the score counts up from a hundred a brick, and the bricks are fewer', scored && stats.score >= 300 && stats.bricks < 24 && stats.lives === 3, JSON.stringify(stats));
  const sampled = await page.evaluate(() => new Promise((done) => {
    const e = window.lumen, ms = [], t0 = performance.now();
    let n = 0;
    const tick = () => { ms.push(e.updateMs()); n++; if (performance.now() - t0 > 2000) done({ fps: n * 1000 / (performance.now() - t0), worst: Math.max(...ms), mean: ms.reduce((s, v) => s + v, 0) / ms.length }); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }));
  check(`the loop runs with the display (${sampled.fps.toFixed(0)} frames a second) and a step of the game costs ${sampled.mean.toFixed(3)} ms on average, ${sampled.worst.toFixed(3)} at worst`, sampled.fps > 20 && sampled.worst < 8, JSON.stringify(sampled));
  check('the score is not read out as it counts', !/\d{3}/.test(await text('#status')), await text('#status'));
  const inGame = await page.evaluate(() => ({ replay: window.lumen.replayOk(), steps: window.lumen.runSteps(), digest: window.lumen.digest(), combo: window.lumen.combo() }));
  check('the journal of the run gives the game on the screen, step for step', inGame.replay === 1 && inGame.steps > 60, JSON.stringify(inGame));
  await stopBot();
  const kept = await game();
  check('the best score follows the score, and is kept on this device', kept.best >= kept.score && (await page.evaluate(() => localStorage.getItem('lumen-best'))) === String(kept.best) && (await text('#best')).replace(/,/g, '') === String(kept.best), JSON.stringify([kept, await page.evaluate(() => localStorage.getItem('lumen-best'))]));
  await page.reload();
  await until(() => document.body.dataset.phase === '0', 30000);
  await frames(3);
  const again = await game();
  check('the next visit starts from it: the title, with the best of the visit before', again.phase === 0 && again.best === kept.best && again.score === 0 && (await text('#best')).replace(/,/g, '') === String(kept.best), JSON.stringify([again, kept.best]));

  // ── a ball that is not caught ────────────────────────────────────────────────────────────────
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await frames(3);
  await page.keyboard.press('Space');
  await until(() => window.lumen.phase() === 2);
  await page.keyboard.down('ArrowLeft');
  const lost = await until(() => window.lumen.phase() === 1 && window.lumen.lives() === 2, 25000);
  await page.keyboard.up('ArrowLeft');
  check('a lost ball is said with what comes next, and a life is gone', lost && /^Ball lost\. 2 lives left\. Press Space/.test(await text('#status')) && (await text('#lives')) === '2', `${JSON.stringify(await game())} ${await text('#status')}`);
  await page.keyboard.press('Space');
  check('a serve takes the next ball', await until(() => window.lumen.phase() === 2) && (await game()).lives === 2);

  // ── a phone, to read ────────────────────────────────────────────────────────────────────────
  await open(390, 844);
  const phone = await courtBox();
  check('on a phone the court fits the width of the screen and nothing scrolls sideways', phone.width <= 390 && phone.width > 300 && await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), JSON.stringify(phone));
  const drawn = await picture();
  check('and it is drawn at that size', drawn !== null && drawn.colours > 8 && Math.abs(drawn.width / phone.width - await page.evaluate(() => devicePixelRatio)) < 0.05, JSON.stringify(drawn));
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    const rows = [['.about p', 4.5], ['.about a', 4.5], ['.about h2', 4.5], ['.about kbd', 4.5]];
    const failing = [];
    for (const [selector, minimum] of rows) { const c = await contrast(selector); if (c < minimum) failing.push(`${selector} ${c.toFixed(2)}`); }
    check(`text contrast is at least 4.5 : 1 (${scheme} scheme)`, failing.length === 0, failing.join(', '));
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await frames(2);
  check('at 320 px (the width of a page zoomed to 400 %) nothing scrolls sideways', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  // ── the module does not load ───────────────────────────────────────────────────────────────
  const broken = await browser.newPage();
  await broken.route('**/LumenApp.wasm', (route) => route.fulfill({ status: 404, body: 'gone' }));
  await broken.goto(home);
  await broken.waitForFunction(() => document.body.dataset.phase === '-2', null, { timeout: 10000 });
  check('a module that does not load is said so, with what the game needs', /WebAssembly GC/.test(await broken.locator('#status').innerText()));
  await broken.close();
} finally {
  const unexpected = errors.filter((e) => !/404|Failed to load resource/.test(e));
  check('no error on the page', unexpected.length === 0, unexpected.join(' | '));
  await browser.close();
  server.close();
}
process.exit(failures() ? 1 : 0);
