// The page of Lumen: the score, the level, the lives, the card and what a screen reader is told are elements of the page; the court is the canvas the host draws on.
// The host (src/game/lumen-host.ts) is the same one the page of the platform uses; it is bundled with this file by build/site.mjs.
import { mountLumen } from "../../src/game/lumen-host.ts";

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("en-US");
const NAMES = ["Kindling", "Checker", "Cloister", "Diamond", "Hearth"];
const nameOf = (level) => NAMES[(((level - 1) % 5) + 5) % 5];

// the phases of the module: 0 the title, 1 waiting for the serve, 2 playing, 3 a ball was lost, 4 the court is cleared, 5 out
const FAILED = -2, LOADING = -1, TITLE = 0, READY = 1, PLAYING = 2, LOST = 3, CLEARED = 4, OUT = 5;

let phase = LOADING;
let handle = null;

// what the card says while the game waits: [title, text, button]
const card = {
  [LOADING]: ["Lighting the court", "Loading the F# WebAssembly module."],
  [TITLE]: ["Lumen", "Keep the lantern aloft. Clear the glass.", "Serve"],
  [OUT]: ["Out", "Best score stays on this device.", "Serve again"],
};

const show = (phase_, error = "") => {
  const [title, text, button] = phase_ === FAILED
    ? ["The court stayed dark", `${error} Lumen needs WebAssembly GC, which current Chrome, Edge, Firefox and Safari have.`]
    : card[phase_] ?? [];
  const waiting = title !== undefined;
  $("card").hidden = !waiting;
  $("card").classList.toggle("title", phase_ === TITLE);
  if (waiting) {
    $("card-title").textContent = title;
    $("card-text").textContent = text;
    $("serve").hidden = button === undefined;
    if (button) $("serve").textContent = button;
  }
  $("hint").hidden = phase_ !== READY;
  $("banner").hidden = phase_ !== CLEARED;
  document.body.dataset.phase = String(phase_);
};

// what is said to a screen reader, when the game changes and not on every frame: the score is not read out as it counts.  A lost ball and a cleared court pass in a moment and are said
// together with what waits after them, since a live region reads the last thing it was given.
const lives = (n) => `${n} ${n === 1 ? "life" : "lives"}`;
const said = (now, before) => {
  const serve = "Press Space, or click or tap the court, to serve.";
  const level = `Level ${now.level}, ${nameOf(now.level)}.`;
  switch (now.phase) {
    case TITLE: return "Lumen. Press Serve, or Space, to start.";
    case READY: return before.phase === LOST ? `Ball lost. ${lives(now.lives)} left. ${serve}` : before.phase === CLEARED ? `Court cleared. ${level} ${serve}` : `${level} ${lives(now.lives)}. ${serve}`;
    case PLAYING: return before.phase === TITLE || before.phase === OUT || now.level !== before.level ? `${level} ${lives(now.lives)}.` : "";
    case OUT: return `Out. Score ${number.format(now.score)}. Best ${number.format(now.best)}.`;
    default: return "";
  }
};

let seen = { phase: LOADING, lives: 3, level: 1 };
const frame = (s) => {
  $("score").textContent = number.format(s.score);
  $("best").textContent = number.format(s.best);
  $("combo").textContent = s.combo > 1 ? `×${s.combo}` : "";
  if (s.phase === seen.phase && s.lives === seen.lives && s.level === seen.level) return;   // the rest changes with the phase, the lives or the level only
  $("level").textContent = `Level ${Math.max(1, s.level)}`;
  $("level-name").textContent = nameOf(s.level);
  $("lives").setAttribute("aria-label", lives(s.lives));
  [...$("lives").children].forEach((life, i) => life.toggleAttribute("data-on", i < s.lives && s.phase !== TITLE));
  const text = said(s, seen);
  if (text) $("status").textContent = text;
  phase = s.phase;
  show(phase);
  seen = s;
};

// a button of the page serves only when the game waits for it: a Space on the focused button arrives as a click after the game has taken the key
$("serve").addEventListener("click", () => { if (phase === TITLE || phase === OUT) handle?.serve(); });

show(LOADING);
mountLumen($("court"), frame, new URL("lumen.wasm", import.meta.url).href).then(
  (h) => { handle = h; },
  (e) => { phase = FAILED; show(FAILED, e instanceof Error ? e.message : "The court could not start."); $("status").textContent = "The court could not start."; });
