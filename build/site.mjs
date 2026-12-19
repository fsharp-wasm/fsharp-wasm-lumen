// Assembles the page as GitHub Pages serves it: dist/site/  (static files; nothing runs on the server)
//   node build/site.mjs [to=dist/site] [--no-card]      (--no-card: without web/card.png, which build/card.mjs makes from this page)
//
// The page (web/), the bundle of its script and of the host (src/game/lumen-host.ts), the committed module (public/lumen.wasm, which CI has checked
// against the source), and the look of the platform (lib/runtime/runtime: the bar, the tokens).  Pages cannot send response headers, so the
// content security policy is a <meta> as the first element of <head>, before any script or stylesheet it governs; the figures of the text
// (size of the module, lines of the game) are filled in from the files, so that they are not written twice.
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

// what the page may load and run: itself, and WebAssembly.  The JSON-LD block is data, not a script, and the bar of the platform adds no inline style.
const policy = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'";

rmSync(to, { recursive: true, force: true });
mkdirSync(join(to, "runtime"), { recursive: true });

await build({
  entryPoints: [at("web/main.js")], outfile: join(to, "lumen.js"), bundle: true, format: "esm", target: "es2022", minify: true, logLevel: "warning",
  alias: { "@/lib/preview-path-prefix": at("build/preview-path-prefix.ts"), "@": at("src") },
});
for (const f of ["lumen.css", "favicon.svg", ...(card ? ["card.png"] : [])]) cpSync(at("web", f), join(to, f));
cpSync(at("public/lumen.wasm"), join(to, "lumen.wasm"));
for (const f of ["frame.js", "theme.css", "tokens.css", "logo.png"]) cpSync(at("lib/runtime/runtime", f), join(to, "runtime", f));

const bytes = statSync(at("public/lumen.wasm")).size;
const lines = readFileSync(at("wasm/Lumen.fs"), "utf8").trimEnd().split("\n").length;
const figures = { url, bytes: bytes.toLocaleString("en-US"), kb: String(Math.round(bytes / 1000)), lines: String(lines) };
const html = readFileSync(at("web/index.html"), "utf8")
  .replace(/\{\{(\w+)\}\}/g, (_, key) => figures[key] ?? (() => { throw new Error(`index.html asks for {{${key}}}, which build/site.mjs does not know`); })())
  .replace(/<head[^>]*>/i, (open) => `${open}\n  <meta http-equiv="Content-Security-Policy" content="${policy}">`);
writeFileSync(join(to, "index.html"), html);
console.log(`site: ${to} (module ${bytes} bytes, game ${lines} lines, ${statSync(join(to, "lumen.js")).size} bytes of script)`);

// the rewrite on the platform's stack, beside the page that is live: next/ (build/compile.sh game/Lumen.Browser dist/next makes the module; without it the page is left out)
const nextWasm = process.env.LUMEN_NEXT_WASM ?? at("dist/next/LumenApp.wasm");
if (existsSync(nextWasm)) {
  const next = join(to, "next");
  mkdirSync(next, { recursive: true });
  await build({ entryPoints: [at("web/next/main.js")], outfile: join(next, "lumen.js"), bundle: true, format: "esm", target: "es2022", minify: true, logLevel: "warning" });
  cpSync(at("web/next/next.css"), join(next, "next.css"));
  cpSync(nextWasm, join(next, "LumenApp.wasm"));
  const sources = ["game/Lumen/Level.fs", "game/Lumen/Sim.fs", "game/Lumen.App/Model.fs", "game/Lumen.App/View.fs", "game/Lumen.App/App.fs", "game/Lumen.Browser/LumenApp.fs"];
  const gameLines = sources.reduce((n, f) => n + readFileSync(at(f), "utf8").trimEnd().split("\n").length, 0);
  const testCount = ["tests/Lumen.Tests/Tests.fs", "tests/Lumen.Tests/AppTests.fs"].reduce((n, f) => n + (readFileSync(at(f), "utf8").match(/testCase "/g) ?? []).length, 0);
  const nextBytes = statSync(nextWasm).size;
  const nextFigures = { url, bytes: nextBytes.toLocaleString("en-US"), kb: String(Math.round(nextBytes / 1000)), lines: String(gameLines), tests: String(testCount) };
  writeFileSync(join(next, "index.html"), readFileSync(at("web/next/index.html"), "utf8")
    .replace(/\{\{(\w+)\}\}/g, (_, key) => nextFigures[key] ?? (() => { throw new Error(`next/index.html asks for {{${key}}}, which build/site.mjs does not know`); })())
    .replace(/<head[^>]*>/i, (open) => `${open}\n  <meta http-equiv="Content-Security-Policy" content="${policy}">`));
  console.log(`site: next/ (module ${nextBytes} bytes, game ${gameLines} lines, ${testCount} tests)`);
} else console.log(`site: no next/ (${nextWasm} is not there)`);
