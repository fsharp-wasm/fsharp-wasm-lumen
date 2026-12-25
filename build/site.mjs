// Assembles the site as GitHub Pages serves it: dist/site/  (static files; nothing runs on the server)
//   node build/site.mjs [to=dist/site] [--no-card]      (--no-card: without web/card.png, which build/card.mjs makes from the page at the root)
//
//   /      the WasmGC scene graph version: web/, the module of game/ (build/compile.sh game/Lumen.Browser dist/scene makes dist/scene/LumenApp.wasm; $LUMEN_SCENE_WASM names another)
//   /js/   the JS version, the first Lumen: web/js/, the committed module (public/lumen.wasm, which CI has checked against wasm/Lumen.fs), and its host (src/game/lumen-host.ts)
//
// The look of the platform (@fsharp-wasm/runtime, runtime/: the bar, the tokens) and web/lumen.css are shared.  Pages cannot send response headers, so the content security policy is a
// <meta> as the first element of <head>, before any script or stylesheet it governs; the figures of the text (size of a module, lines of a game) are filled in from the files,
// so that they are not written twice.
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const card = !args.includes("--no-card");
const to = resolve(args.find((a) => !a.startsWith("--")) ?? join(root, "dist/site"));
const url = process.env.SITE_URL ?? "https://fsharp-wasm.github.io/fsharp-wasm-lumen/";
const at = (...p) => join(root, ...p);
const lines = (files) => files.reduce((n, f) => n + readFileSync(at(f), "utf8").trimEnd().split("\n").length, 0);
const tests = (files) => files.reduce((n, f) => n + (readFileSync(at(f), "utf8").match(/testCase "/g) ?? []).length, 0);

// what the page may load and run: itself, and WebAssembly.  The JSON-LD block is data, not a script, and the bar of the platform adds no inline style.
const policy = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'";

const sceneWasm = process.env.LUMEN_SCENE_WASM ?? at("dist/scene/LumenApp.wasm");
if (!existsSync(sceneWasm)) throw new Error(`${sceneWasm} is not there: bash build/compile.sh game/Lumen.Browser dist/scene`);

/** One page of the site: its HTML with the figures filled in and the policy first in <head>, and the bundle of its script, in `dir` below the site. */
const page = async (dir, entry, module, figures) => {
  const out = join(to, dir);
  mkdirSync(out, { recursive: true });
  await build({
    entryPoints: [at(entry)], outfile: join(out, "lumen.js"), bundle: true, format: "esm", target: "es2022", minify: true, logLevel: "warning",
    alias: { "@/lib/preview-path-prefix": at("build/preview-path-prefix.ts"), "@": at("src") },
  });
  cpSync(module.from, join(out, module.as));
  const size = statSync(module.from).size;
  const known = { url, bytes: size.toLocaleString("en-US"), kb: String(Math.round(size / 1000)), ...figures };
  writeFileSync(join(out, "index.html"), readFileSync(at(entry, "..", "index.html"), "utf8")
    .replace(/\{\{(\w+)\}\}/g, (_, key) => known[key] ?? (() => { throw new Error(`${dir || "/"}index.html asks for {{${key}}}, which build/site.mjs does not know`); })())
    .replace(/<head[^>]*>/i, (open) => `${open}\n  <meta http-equiv="Content-Security-Policy" content="${policy}">`));
  return `${dir || "/"} (module ${size} bytes, game ${known.lines} lines, ${statSync(join(out, "lumen.js")).size} bytes of script)`;
};

rmSync(to, { recursive: true, force: true });
mkdirSync(join(to, "runtime"), { recursive: true });
for (const f of ["lumen.css", "scene.css", "favicon.svg", ...(card ? ["card.png"] : [])]) cpSync(at("web", f), join(to, f));
for (const f of ["frame.js", "theme.css", "tokens.css", "logo.png"]) cpSync(at("node_modules/@fsharp-wasm/runtime/runtime", f), join(to, "runtime", f));

const scene = await page("", "web/main.js", { from: sceneWasm, as: "LumenApp.wasm" }, {
  lines: String(lines(["game/Lumen/Level.fs", "game/Lumen/Sim.fs", "game/Lumen.App/Model.fs", "game/Lumen.App/View.fs", "game/Lumen.App/App.fs", "game/Lumen.Browser/LumenApp.fs"])),
  tests: String(tests(["tests/Lumen.Tests/Tests.fs", "tests/Lumen.Tests/AppTests.fs"])),
});
const js = await page("js", "web/js/main.js", { from: at("public/lumen.wasm"), as: "lumen.wasm" }, { lines: String(lines(["wasm/Lumen.fs"])) });
console.log(`site: ${to}\n  ${scene}\n  ${js}`);
