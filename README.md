# Lumen

Keep the lantern aloft, clear the glass: a breakout, in two versions side by side until the maintainer says the new one replaces the old.

- **The rewrite (`game/`)** is a program of the platform's stack: the rules are a pure step function (`Sim.step`, 60 Hz, random numbers from a seed, every run a journal that replays to the
  same game), the game is a model, update and view of `FSharp.Gui`'s shell, the picture is a scene of `FSharp.Graphics`, and the canvas, the pointer, the keys, the sound and the best score
  come from the runtime (`lib/runtime`). The page (`web/next/`) only starts the module and tells a screen reader what a drawing cannot. It is built as `/next/` beside the old page.
- **The old game (`wasm/Lumen.fs`)** compiled to WebAssembly GC by [fsharp-wasm](https://github.com/fsharp-wasm/fsharp-wasm); the page (`src/`) is its host: the canvas, the pointer and the keys, the
  sound, the best score in `localStorage`. The module asks the host for five things (`clear`, `cam`, `fillRect`, `fillCircle`, `tone`) and passes numbers only. It stays as the benchmark
  of the rewrite and is what the live page serves.

| | old (`wasm/`) | rewrite (`game/`) |
|---|---|---|
| module | 11 013 bytes, 596 lines of F# | 229 401 bytes (with the scene graph, the shell and the text engine), 863 lines of F# in three projects |
| rules tested | `tests/play.mjs` through the host imports | 30 tests (`tests/Lumen.Tests`), the same under .NET and as WebAssembly GC |
| page tested | `tests/e2e/lumen.mjs` (19 checks), `tests/e2e/page.mjs` (33) | `tests/e2e/next.mjs` (39) |

The figures are of 2026-12-19; the rewrite's step of the game costs 0.007 ms on average and 0.1 ms at worst (`updateMs`, 2 s of play in headless Chromium), at 60 frames a second.

## Build and test

```bash
git submodule update --init lib/runtime
export FSHARP_WASM_DIR=<a checkout of fsharp-wasm> FSHARP_COMPILER=<its vendor/fsharp/artifacts/bin/fsc/Release/net10.0/fsc.dll>
bash build/build.sh              # wasm/Lumen.fs -> dist/Lumen.wasm, validated by wasm-tools
node tests/play.mjs              # the game without a screen, under Node: rules, levels, a pinned 40 seconds
npm install --ignore-scripts && npx playwright install chromium
node tests/e2e/lumen.mjs         # the game behind its host, in Chromium
```

`FSHARP_WASM_BIN` (the executable of a release) works in place of `FSHARP_WASM_DIR`. The compiler revision CI builds with is
`COMPILER_REF` in `.github/workflows/ci.yml`.

## The committed module

The host that serves the page has no F# compiler, so the module is committed: `public/lumen.wasm`, with its text and interface in
`wasm/output/`. After a change of `wasm/`:

```bash
bash build/build.sh --publish    # dist/ -> public/lumen.wasm, wasm/output/
bash build/build.sh --check      # what CI does: fail when the committed module is not what the source compiles to
```

The compiler is deterministic (the same revision compiles the same bytes, measured 2026-12-18), so the check is a byte comparison.

## The rewrite

```bash
git submodule update --init lib/runtime lib/fsharp-wasm-core lib/graphics lib/gui lib/wasmecto
bash build/test.sh                                   # the rules, under .NET and compiled to WebAssembly GC
bash build/compile.sh game/Lumen.Browser dist/next   # dist/next/LumenApp.wasm
node build/site.mjs --no-card                        # dist/site, with /next/ when dist/next/LumenApp.wasm exists
node tests/e2e/next.mjs                              # the page, in Chromium: the keys and the wheel, the pointer, a serve five ways, the sound, a bot's game, the best score across a reload, a phone, a module that does not load
```

`/next/` is `noindex` until it replaces the old page. The module is not committed (the old one is, because the host that serves the live page has no compiler): CI builds it, and the `pages` artifact carries it to `/next/` when `main` is published.

## What the tests cover

- `tests/play.mjs`: the exports and imports of the module; the court of each level; the first frame; paddle by key and pointer; a
  game without a catch (three balls lost, game over, a new game keeps the best score); a long rally (score, combo, the next level);
  a stall of ten seconds counts as 50 ms; every frame is one picture of finite numbers and colours in 0..1; the same script is the same
  game, bit for bit (the hash of every call the module makes to the host is pinned).
- `tests/e2e/lumen.mjs`: `src/game/lumen-host.ts`, bundled with esbuild, in Chromium: the court's pixels, the pointer and the keys, a
  serve and a brick, the best score across a reload, a phone-shaped window, `stop`.

- `tests/e2e/page.mjs`: the page of Pages (below), as GitHub Pages serves it, below a path, in Chromium: what is in the HTML before a script runs (title,
  description, canonical, Open Graph, JSON-LD, the text, the content security policy), a visitor without scripts, the game behind the page (Space and
  Enter on the button, a brick, the best score), what a screen reader is told, the keyboard (Tab to the button, a ring), text contrast in the light and the
  dark scheme, 320 px wide without sideways scrolling, a module that does not load.

The page's React shell (`src/components`, `src/routes`) is not built here: it imports modules of the platform it was made on that are
not in this repository (`@/lib/auth/provider`, `@/components/preview-host-bridge`). The test bundles the host alone and stubs the one
platform module it needs (`build/preview-path-prefix.ts`).

## The page on GitHub Pages

`web/` is a page of its own, beside the React page of the platform (which stays as it is): semantic HTML with the facts of the game as text, `description`,
canonical, Open Graph and Twitter tags, JSON-LD (`VideoGame`), a `<noscript>`, a score, a level and lives that are text, and what is said to a screen
reader as the game changes. It carries no framework: the look is the platform's (`lib/runtime/runtime`: the bar, the tokens, light and dark), the game
section keeps the colours of the court, and the script is `web/main.js` bundled with the host.

```bash
node build/site.mjs              # dist/site: the page, the bundle, the committed module, the look; the figures of the text are read from the files
node tests/e2e/page.mjs          # the page below a path (/fsharp-wasm-lumen/), in Chromium
node build/card.mjs              # web/card.png (1200 x 630, the link preview) from the page itself
```

CI builds and tests it and keeps `dist/site` as the `pages` artifact; `.github/workflows/pages.yml` publishes that artifact after a green run on `main`.
It needs **Settings → Pages → Source: GitHub Actions** in the repository, and the address `https://fsharp-wasm.github.io/fsharp-wasm-lumen/` (the
canonical address in `web/index.html` and `build/site.mjs`, `SITE_URL` to change it). Pages sends no response headers, so the content security policy
is a `<meta>` (`build/site.mjs`).

What is not done: a `robots.txt` and a `sitemap.xml` are read at the root of a host, which is the site `fsharp-wasm.github.io`, not this project page;
a search engine finds the page from the links of that site. The court is a drawing on a canvas, so a screen reader is told the events of the game but not
the picture; the game does not honour `prefers-reduced-motion`. Whether Googlebot indexes a page that runs WebAssembly GC was not measured.

## Licence

Apache-2.0 (`LICENSE`, `NOTICE`).
