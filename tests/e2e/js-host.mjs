// End-to-end: the JS version of the game as the page holds it.  dist/Lumen.wasm runs in a real Chromium (WebAssembly GC), behind the real host
// (src/game/lumen-host.ts: canvas, pointer, keys, sound, the best score in localStorage).  tests/play.mjs judges the game without a screen;
// this is the proof that the host takes events, draws what the module asks for, and keeps what the player earned.
//   bash build/build.sh && node tests/e2e/js-host.mjs
import { mkdirSync, copyFileSync, cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { serve, launch, checker } from '../../lib/runtime/tests/e2e/lib.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const site = `${root}dist/e2e`;
mkdirSync(site, { recursive: true });
// the host is TypeScript that imports "@/…": a bundle of it, with the one module the platform provides replaced by a stub
await build({
  entryPoints: [`${root}src/game/lumen-host.ts`], bundle: true, format: 'esm', outfile: `${site}/host.js`, logLevel: 'warning',
  alias: { '@/lib/preview-path-prefix': `${root}build/preview-path-prefix.ts`, '@': `${root}src` },
});
copyFileSync(`${root}tests/e2e/index.html`, `${site}/index.html`);
copyFileSync(`${root}dist/Lumen.wasm`, `${site}/lumen.wasm`);

const { server, base } = await serve(site);
const { check, failures } = checker();
const { browser, page, errors } = await launch();

// the court's colours (wasm/Lumen.fs: clear 0.078 0.090 0.059, the court 0.098 0.114 0.075, a brick 0.24 0.56 0.45, the paddle 0.86 0.62 0.29), as bytes
const COLOUR = { outside: [20, 23, 15], court: [25, 29, 19], brick: [61, 143, 115], paddle: [219, 158, 74] };
const near = (a, b, tolerance = 3) => a.every((v, i) => Math.abs(v - b[i]) <= tolerance);
const pixel = (x, y) => page.evaluate(([x, y]) => { const c = document.getElementById('c'); const d = c.getContext('2d').getImageData(Math.round(x * c.width / c.clientWidth), Math.round(y * c.height / c.clientHeight), 1, 1).data; return [d[0], d[1], d[2]]; }, [x, y]);
const frames = (n) => page.evaluate((n) => new Promise((done) => { const to = window.frames + n; const poll = () => (window.frames >= to ? done() : requestAnimationFrame(poll)); poll(); }), n);
const stats = () => page.evaluate(() => window.stats);
// the bricks of the first court that the picture shows: 8 columns and 3 rows, sampled at the middle of each place (a brick is 50 x 22, the gaps 7)
const bricksShown = async () => {
  let n = 0;
  for (const row of [0, 1, 2]) for (let col = 0; col < 8; col++) if (near(await pixel(18 + col * 57.25 + 25, 34 + row * 29 + 15), COLOUR.brick)) n++;
  return n;
};
const open = async (width, height) => {
  await page.setViewportSize({ width, height });
  await page.goto(`${base}/`);
  await page.waitForFunction(() => window.stats || window.failed, null, { timeout: 30000 });
  const failed = await page.evaluate(() => window.failed);
  if (failed) throw new Error(failed);
  await frames(3);
};

try {
  // the court at its own size: 480 x 800 pixels, one to one
  await open(480, 800);
  const first = await stats();
  check('the module loads and waits for a serve', first.phase === 0 && first.bricks === 24 && first.lives === 3 && first.score === 0, JSON.stringify(first));
  // the paddle is sampled beside the ball, which sits on it with a glow
  check('the court, a brick and the paddle are drawn', near(await pixel(240, 400), COLOUR.court) && (await bricksShown()) === 24 && near(await pixel(200, 749), COLOUR.paddle),
    JSON.stringify([await pixel(240, 400), await bricksShown(), await pixel(200, 749)]));
  check('outside the court is the colour of the wall', near(await pixel(4, 400), COLOUR.outside), JSON.stringify(await pixel(4, 400)));
  const t0 = Date.now(), f0 = await page.evaluate(() => window.frames);
  await page.waitForTimeout(1000);
  const fps = ((await page.evaluate(() => window.frames)) - f0) * 1000 / (Date.now() - t0);
  check(`the loop runs with the display (${fps.toFixed(0)} frames a second)`, fps > 20, String(fps));

  // the pointer holds the paddle; the keys move it
  await page.mouse.move(100, 400);
  await frames(3);
  check('the pointer moves the paddle', near(await pixel(60, 749), COLOUR.paddle) && near(await pixel(240, 749), COLOUR.court), JSON.stringify([await pixel(60, 749), await pixel(240, 749)]));
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowRight');
  await frames(3);
  // 400 ms at 520 px a second: the paddle, 116 wide, was at 42 and is now at about 250
  check('a key moves the paddle', !near(await pixel(60, 749), COLOUR.paddle) && near(await pixel(270, 749), COLOUR.paddle), JSON.stringify([await pixel(60, 749), await pixel(270, 749)]));

  // a serve: the game starts with the paddle in the middle and the ball goes where the pointer is, and takes a brick on its way
  await page.mouse.move(240, 400);
  await frames(3);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.stats.phase === 2, null, { timeout: 2000 });
  check('a serve starts the game', true);
  await page.waitForFunction(() => window.stats.score > 0, null, { timeout: 8000 }).catch(() => undefined);
  const hit = await stats();
  check('the ball takes a brick: score and one brick less', hit.score === 100 && hit.bricks === 23 && hit.lives === 3, JSON.stringify(hit));
  await frames(40);                                       // the sparks of the brick fade
  check('the picture shows one brick less', (await bricksShown()) === 23, String(await bricksShown()));

  // what the player earned is kept on this device, and the next visit starts from it
  check('the best score is kept in localStorage', await page.evaluate(() => localStorage.getItem('lumen-best')) === '100');
  await open(480, 800);
  check('the next visit shows it', (await stats()).best === 100, JSON.stringify(await stats()));

  // the keys are the game's while the court is what is looked at, and the page's otherwise (the page of Pages has text and links below the court)
  const keydown = (code, extra = {}) => page.evaluate(([code, extra]) => {
    const ev = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...extra });
    document.getElementById('b').dispatchEvent(ev);
    return ev.defaultPrevented;
  }, [code, extra]);
  const press = (code, extra = {}) => page.evaluate(([code, extra]) => {
    const ev = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...extra });
    document.body.dispatchEvent(ev);
    return ev.defaultPrevented;
  }, [code, extra]);
  check('a shortcut (Ctrl+D) is the browser\'s, not the paddle\'s', (await press('KeyD', { ctrlKey: true })) === false);
  check('a key on a button of the page is the button\'s: Enter does not serve', (await keydown('Enter')) === false && (await stats()).phase === 0, JSON.stringify(await stats()));
  await page.focus('#b');
  await page.keyboard.press('Space');
  check('and Space clicks it, once', (await page.evaluate(() => window.clicks)) === 1 && (await stats()).phase === 0, `${await page.evaluate(() => window.clicks)} clicks, phase ${(await stats()).phase}`);
  await page.evaluate(() => { window.scrollTo(0, document.body.scrollHeight); document.activeElement.blur(); });
  await frames(2);
  check('with the court scrolled away a key scrolls the page: it does not serve', (await press('Space')) === false && (await stats()).phase === 0, JSON.stringify(await stats()));
  await page.evaluate(() => window.scrollTo(0, 0));
  await frames(2);
  const taken = await press('Space');
  await frames(3);                                        // the module reads the key on its next tick
  check('with the court in view the same key serves', taken === true && (await stats()).phase >= 1, JSON.stringify([taken, await stats()]));

  // a phone: the court is scaled into the screen and centred, and the wall shows above and below it
  await open(390, 844);
  check('on a phone the court is scaled and centred', near(await pixel(195, 422), COLOUR.court) && near(await pixel(195, 20), COLOUR.outside) && near(await pixel(195, 830), COLOUR.outside),
    JSON.stringify([await pixel(195, 422), await pixel(195, 20), await pixel(195, 830)]));
  // stopping releases the keys and the frame loop
  await page.evaluate(() => window.lumen.stop());
  const stopped = await page.evaluate(() => window.frames);
  await page.waitForTimeout(300);
  check('stop ends the loop', (await page.evaluate(() => window.frames)) === stopped);
} finally {
  check('no error on the page', errors.length === 0, errors.join(' | '));
  await browser.close();
  server.close();
}
process.exit(failures() ? 1 : 0);
