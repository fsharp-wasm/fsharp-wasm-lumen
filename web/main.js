// The page of the rewrite: it starts the module and says to a screen reader what the module cannot (the court is a drawing).  Everything else — the pointer, the keys, the sound, the best score —
// is the module's own, through the runtime of the platform (runtime/gfx.js forwards the events, Browser.Audio and Browser.Storage are its imports).
import { boot } from "../node_modules/@fsharp-wasm/runtime/runtime/boot.js";
import { mount } from "../node_modules/@fsharp-wasm/runtime/runtime/gfx.js";

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("en-US");
const NAMES = ["Kindling", "Checker", "Cloister", "Diamond", "Hearth"];
const nameOf = (level) => NAMES[(((level - 1) % 5) + 5) % 5];

// the phases of the module: 0 the title, 1 waiting for the serve, 2 playing, 3 a ball was lost, 4 the court is cleared, 5 out
const TITLE = 0, READY = 1, PLAYING = 2, LOST = 3, CLEARED = 4, OUT = 5;

const lives = (n) => `${n} ${n === 1 ? "life" : "lives"}`;

// what is said when the game changes phase and not on every frame: the score is not read out as it counts.  A lost ball and a cleared court pass in a moment and are said together with what waits
// after them, since a live region reads the last thing it was given.
const said = (now, before, g) => {
  const serve = "Press Space, or click or tap the court, to serve.";
  const level = `Level ${g.level}, ${nameOf(g.level)}.`;
  switch (now) {
    case TITLE: return "Lumen. Click the court or press Space to start.";
    case READY: return before === LOST ? `Ball lost. ${lives(g.lives)} left. ${serve}` : before === CLEARED ? `Court cleared. ${level} ${serve}` : `${level} ${lives(g.lives)}. ${serve}`;
    case PLAYING: return before === TITLE || before === OUT ? `${level} ${lives(g.lives)}.` : "";
    case OUT: return `Out. Score ${number.format(g.score)}. Best ${number.format(g.best)}.`;
    default: return "";
  }
};

const canvas = $("court");
let read = null;   // the numbers the module offers, once it runs

const facts = () => {
  if (!read) return;
  const g = { phase: read.phase(), score: read.score(), best: read.best(), level: read.level(), lives: read.lives() };
  $("score").textContent = number.format(g.score);
  $("best").textContent = number.format(g.best);
  $("level").textContent = `${g.level}, ${nameOf(g.level)}`;
  $("lives").textContent = String(g.lives);
  return g;
};

// the module says when the phase changes (Gfx.announce "phase" now before); listen before it starts
canvas.addEventListener("gfx", (e) => {
  if (e.detail.kind !== "phase") return;
  const now = Number(e.detail.a), before = Number(e.detail.b);
  document.body.dataset.phase = String(now);
  const g = facts();
  const text = g && said(now, before, g);
  if (text) $("status").textContent = text;
});

try {
  const instance = await boot({ wasm: new URL("LumenApp.wasm", import.meta.url), entry: "start" });
  if (!instance) throw new Error("The module did not start.");
  read = instance.exports;
  mount(instance, "court");
  canvas.focus({ preventScroll: true });
  facts();
  setInterval(facts, 500);   // the list beside the canvas follows the score without being a live region
} catch (error) {
  document.body.dataset.phase = "-2";
  $("status").textContent = "The court could not start. Lumen needs WebAssembly GC, which current Chrome, Edge, Firefox and Safari have.";
  console.error(error);
}
