// The game without a screen: the compiled module (dist/Lumen.wasm) under Node, with imports that record what the module asks the host to
// draw and play.  Nothing here reads a clock: a script of pointer and key events is a function of the frame number, so a run is the same
// run every time, and the checks can be exact.
//   bash build/build.sh && node tests/play.mjs            (LUMEN_WASM=<file> judges another module)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const wasm = process.env.LUMEN_WASM ?? fileURLToPath(new URL('../dist/Lumen.wasm', import.meta.url));
const compiled = await WebAssembly.compile(readFileSync(wasm));

const DT = 1 / 60;
const COURT = { w: 480, h: 800 };
const [IDLE, READY, PLAYING, LOST, CLEARED, OVER] = [0, 1, 2, 3, 4, 5];
const KEY = { left: 1, right: 2, serve: 3 };
const POINTER = { move: 0, press: 1, drag: 2, release: 3 };

/** A host that keeps count: an FNV-1a hash over every call and its arguments (bit for bit), and the calls that no canvas could take. */
const recorder = () => {
  const bits = new DataView(new ArrayBuffer(8));
  const seen = { clear: 0, cam: 0, fillRect: 0, fillCircle: 0, tone: 0 };
  const faults = [];
  let hash = 0x811c9dc5;
  const mix = (n) => { hash = Math.imul(hash ^ n, 0x01000193) >>> 0; };
  // [name, which arguments are colour channels or an alpha (0..1), which are an extent (>= 0)]
  const call = (name, channels = [], extents = []) => (...args) => {
    seen[name]++;
    mix(name.length * 131 + name.charCodeAt(0));
    args.forEach((a, i) => {
      bits.setFloat64(0, a);
      mix(bits.getUint32(0)); mix(bits.getUint32(4));
      if (!Number.isFinite(a)) faults.push(`${name}#${i} is ${a}`);
      else if (channels.includes(i) && (a < 0 || a > 1)) faults.push(`${name}#${i} = ${a}, a colour channel`);
      else if (extents.includes(i) && a < 0) faults.push(`${name}#${i} = ${a}, an extent`);
    });
  };
  const imports = {
    env: { consolePrint: () => undefined },
    draw: { clear: call('clear', [0, 1, 2]), cam: call('cam'), fillRect: call('fillRect', [4, 5, 6, 7], [2, 3]), fillCircle: call('fillCircle', [3, 4, 5, 6], [2]) },
    sfx: { tone: call('tone') },
  };
  return { imports, seen, faults, digest: () => hash.toString(16).padStart(8, '0') };
};

/** A game as the page holds it: the module's exports, a world, and what the host was asked for. */
const game = (best = 0) => {
  const rec = recorder();
  const ex = new WebAssembly.Instance(compiled, rec.imports).exports;
  const w = ex.init(best);
  const stats = () => ({ phase: ex.phase(w), score: ex.score(w), best: ex.best(w), lives: ex.lives(w), level: ex.level(w), bricks: ex.bricks(w), combo: ex.combo(w) });
  const tap = (code) => { ex.key(w, code, 1); ex.key(w, code, 0); };
  return { ex, w, rec, stats, tap, tick: (dt = DT) => ex.tick(w, dt) };
};

/** A deterministic stream of numbers in [0, 1): the same "random" jitter in every run. */
const lcg = (seed) => () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x80000000;

/** The changes of phase the rules allow from one frame to the next at 60 Hz (the pause after a lost ball and after a cleared court is longer than a frame). */
const MOVES = new Set(['0>2', '1>2', '2>3', '2>4', '2>5', '3>1', '4>1', '5>2']);

/**
 * Plays `frames` frames, `policy(g, frame)` first (it moves the pointer, taps a key), and judges every frame against the rules:
 * the score never falls inside a game, lives never grow, the phase follows MOVES, the ball and the paddle stay in the court.
 */
const play = (g, frames, policy) => {
  let before = g.stats();
  for (let f = 0; f < frames; f++) {
    policy(g, f);
    const phase = g.tick();
    const now = g.stats();
    const at = `frame ${f}`;
    assert.equal(phase, now.phase, `${at}: tick answers the phase`);
    if (now.phase !== before.phase) assert.ok(MOVES.has(`${before.phase}>${now.phase}`), `${at}: phase ${before.phase} to ${now.phase}`);
    const restarted = before.phase === OVER && now.phase === PLAYING;
    if (!restarted) {
      assert.ok(now.score >= before.score, `${at}: the score fell from ${before.score} to ${now.score}`);
      assert.ok(now.lives <= before.lives, `${at}: lives grew from ${before.lives} to ${now.lives}`);
    }
    assert.ok(now.best >= now.score, `${at}: best ${now.best} is below the score ${now.score}`);
    assert.ok(now.lives >= 0 && now.lives <= 3, `${at}: ${now.lives} lives`);
    assert.ok(now.bricks >= 0, `${at}: ${now.bricks} bricks`);
    const x = g.ex.ballX(g.w), px = g.ex.paddleX(g.w);
    assert.ok(Number.isFinite(x) && x >= 0 && x <= COURT.w, `${at}: the ball is at x = ${x}`);
    assert.ok(px >= 12 - 1e-9 && px <= COURT.w - 12, `${at}: the paddle is at x = ${px}`);
    before = now;
  }
  return g.stats();
};

// the paddle under the ball, off centre by a jitter that changes every 20 frames: the ball goes in every direction a paddle can send it
const follow = (seed) => { const r = lcg(seed); let off = 0; return (g, f) => { if (f % 20 === 0) off = (r() - 0.5) * 80; g.ex.pointer(g.w, g.ex.ballX(g.w) + off, 0, POINTER.move); }; };
// the paddle on the other side of the court from the ball: every ball is lost
const avoid = (g) => g.ex.pointer(g.w, g.ex.ballX(g.w) < COURT.w / 2 ? COURT.w : 0, 0, POINTER.move);
// serve when the game waits for a serve
const serving = (policy) => (g, f) => { const p = g.ex.phase(g.w); if (p === IDLE || p === READY || p === OVER) g.tap(KEY.serve); policy(g, f); };

test('the module offers the host what it uses', () => {
  const names = ['init', 'tick', 'pointer', 'key', 'score', 'best', 'lives', 'level', 'bricks', 'combo', 'phase', 'ballX', 'paddleX'];
  const ex = game().ex;
  for (const n of names) assert.equal(typeof ex[n], 'function', n);
  const imports = WebAssembly.Module.imports(compiled).map((i) => `${i.module}.${i.name}`).sort();
  assert.deepEqual(imports, ['draw.cam', 'draw.clear', 'draw.fillCircle', 'draw.fillRect', 'sfx.tone'], 'what the host must provide');
});

test('the court of each level: rows, hit points, and the bricks that are kept', () => {
  const g = game();
  const kept = (level) => { const rows = g.ex.rowCount(level); let n = 0; for (let r = 0; r < rows; r++) for (let c = 0; c < 8; c++) n += g.ex.shouldKeep(level, r, c, rows); return n; };
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 20].map(g.ex.rowCount), [3, 4, 5, 6, 6, 6, 6, 6]);
  // the pattern follows level % 5: 1 and 0 full, 2 a checker board, 3 a frame, 4 a diamond; the rows grow to six
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(kept), [24, 16, 22, 12, 48, 48, 24, 24, 12, 48]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((r) => g.ex.brickHp(1, r)), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual([0, 1, 2].map((r) => g.ex.brickHp(2, r)), [2, 1, 1], 'a tougher top row from the second level');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((r) => g.ex.brickHp(4, r)), [1, 2, 3, 1, 2, 3], 'one to three hits from the fourth');
  for (const level of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    g.ex.prepareLevel(g.w, level);
    assert.equal(g.stats().bricks, kept(level), `level ${level}: the bricks laid are the bricks kept`);
    assert.equal(g.stats().level, level);
  }
});

test('the first frame: waiting for a serve, a court drawn, nothing played', () => {
  const g = game(1234);
  g.tick();
  assert.deepEqual(g.stats(), { phase: IDLE, score: 0, best: 1234, lives: 3, level: 1, bricks: 24, combo: 0 }, 'the best score of an earlier visit is kept');
  assert.equal(g.rec.seen.clear, 1);
  assert.equal(g.rec.seen.cam, 1);
  assert.ok(g.rec.seen.fillRect > 24 * 3, 'a court, 24 bricks with a shadow and a gloss, a paddle');
  assert.equal(g.rec.seen.tone, 0);
  assert.deepEqual(g.rec.faults, []);
});

test('a serve starts the game, and each key and the pointer move the paddle', () => {
  const g = game();
  g.tick();
  const x0 = g.ex.paddleX(g.w);
  g.ex.key(g.w, KEY.left, 1);
  for (let i = 0; i < 10; i++) g.tick();
  const left = g.ex.paddleX(g.w);
  assert.ok(left < x0 - 50, `left moved the paddle from ${x0} to ${left}`);
  g.ex.key(g.w, KEY.left, 0);
  g.ex.key(g.w, KEY.right, 1);
  for (let i = 0; i < 40; i++) g.tick();
  assert.ok(g.ex.paddleX(g.w) > left + 100, 'right moves it back');
  g.ex.key(g.w, KEY.right, 0);
  for (let i = 0; i < 120; i++) { g.ex.key(g.w, KEY.right, 1); g.tick(); }
  assert.equal(g.ex.paddleX(g.w), COURT.w - 12 - 116, 'the paddle stops at the right wall');
  g.ex.key(g.w, KEY.right, 0);
  g.ex.pointer(g.w, 100, 0, POINTER.move);
  g.tick();
  assert.equal(g.ex.paddleX(g.w), 100 - 116 / 2, 'the pointer holds the middle of the paddle');
  g.tap(KEY.serve);
  g.tick();
  assert.equal(g.stats().phase, PLAYING);
  assert.equal(g.rec.seen.tone > 0, true, 'the serve is heard');
});

test('a game without a catch: three balls are lost and the game is over; a serve starts the next', () => {
  const g = game();
  const reached = new Set();
  let firstLost;
  play(g, 60 * 60, (gg, f) => {
    const p = gg.ex.phase(gg.w);
    if (p === IDLE || p === READY) gg.tap(KEY.serve);      // the card of a lost game waits for a serve of its own
    avoid(gg);
    reached.add(`${p}:${gg.ex.lives(gg.w)}`);
    if (p === LOST) firstLost ??= f;
  });
  // the ball leaves through the bottom edge of the court (800) and not later: the first ball of this script is gone at this frame
  assert.equal(firstLost, FIRST_LOST_FRAME);
  const { phase, score, best, lives } = g.stats();
  assert.deepEqual([phase, lives], [OVER, 0]);
  for (const s of ['2:3', '3:2', '1:2', '2:2', '3:1', '1:1', '2:1', '5:0']) assert.ok(reached.has(s), `phase:lives ${s} was reached`);
  g.tap(KEY.serve);
  g.tick();
  assert.deepEqual(g.stats(), { phase: PLAYING, score: 0, best, lives: 3, level: 1, bricks: 24, combo: 0 }, 'a new game; the best score stays');
  assert.ok(best >= score);
});

test('a game with a catch: score, combo, best, the next level', () => {
  const g = game();
  const peak = { combo: 0, level: 1 };
  const policy = serving(follow(7));
  play(g, 60 * 150, (gg, f) => { policy(gg, f); const s = gg.stats(); peak.combo = Math.max(peak.combo, s.combo); peak.level = Math.max(peak.level, s.level); });
  const s = g.stats();
  assert.ok(s.score > 2500, `a long rally scores: ${s.score}`);
  assert.ok(peak.combo >= 2 && peak.combo <= 8, `a combo of ${peak.combo}`);
  assert.ok(peak.level >= 2, `the first court is cleared (level ${peak.level})`);
  assert.equal(s.lives, 3, 'a paddle under the ball loses none');
  assert.equal(s.best, s.score, 'without a lost game the best score is the score');
  assert.deepEqual(g.rec.faults, []);
});

test('the time of a frame is clamped: a stall does not let the ball through a brick', () => {
  const run = (dts) => { const g = game(); g.tap(KEY.serve); for (const dt of dts) g.tick(dt); return g; };
  const stalled = run([1 / 60, 10, 1 / 60]);
  const normal = run([1 / 60, 0.05, 1 / 60]);
  assert.equal(stalled.rec.digest(), normal.rec.digest(), 'ten seconds are taken as 50 ms');
  const frozen = run([1 / 60, -3, 0, 1 / 60]);
  const still = run([1 / 60, 0, 0, 1 / 60]);
  assert.equal(frozen.rec.digest(), still.rec.digest(), 'time does not run backwards');
});

test('every frame is one picture: one clear, one camera, and only what a canvas can draw', () => {
  const g = game();
  play(g, 60 * 30, serving(follow(3)));
  assert.equal(g.rec.seen.clear, 60 * 30);
  assert.equal(g.rec.seen.cam, 60 * 30);
  assert.deepEqual(g.rec.faults, [], 'finite numbers, colour channels in 0..1, extents not negative');
});

test('the same script is the same game: a pinned picture of 40 seconds', () => {
  const run = () => { const g = game(); play(g, 60 * 40, serving(follow(2026))); return g; };
  const a = run(), b = run();
  assert.equal(a.rec.digest(), b.rec.digest(), 'two runs');
  // The hash covers every draw and sound call, bit for bit.  It changes when the game, the compiler's arithmetic or the sine changes:
  // look at the game first, then take the new value.
  assert.deepEqual([a.stats().score, a.stats().bricks, a.rec.digest()], PINNED);
});

const FIRST_LOST_FRAME = 324;
// score, bricks left and the hash of the calls after 40 s of follow(2026), for the module that COMPILER_REF compiles (the revision of .github/workflows/ci.yml).
// Measured 2026-12-18 with fsharp-wasm 67a6ed7.  The module that was committed before the pipeline (an older compiler) plays the same game, the same 159677 calls
// with the same arguments up to 2.1e-5 of a court pixel (the sine), so the hash of that module is another.
const PINNED = [1900, 12, '76f14b0a'];
