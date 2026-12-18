# Lumen

Keep the lantern aloft, clear the glass: a breakout. The game is F# (`wasm/Lumen.fs`), compiled to WebAssembly GC by
[fsharp-wasm](https://github.com/fsharp-wasm/fsharp-wasm); the page (`src/`) is its host: the canvas, the pointer and the keys, the
sound, the best score in `localStorage`. The module asks the host for five things (`clear`, `cam`, `fillRect`, `fillCircle`, `tone`) and
passes numbers only.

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

## What the tests cover

- `tests/play.mjs`: the exports and imports of the module; the court of each level; the first frame; paddle by key and pointer; a
  game without a catch (three balls lost, game over, a new game keeps the best score); a long rally (score, combo, the next level);
  a stall of ten seconds counts as 50 ms; every frame is one picture of finite numbers and colours in 0..1; the same script is the same
  game, bit for bit (the hash of every call the module makes to the host is pinned).
- `tests/e2e/lumen.mjs`: `src/game/lumen-host.ts`, bundled with esbuild, in Chromium: the court's pixels, the pointer and the keys, a
  serve and a brick, the best score across a reload, a phone-shaped window, `stop`.

The page's React shell (`src/components`, `src/routes`) is not built here: it imports modules of the platform it was made on that are
not in this repository (`@/lib/auth/provider`, `@/components/preview-host-bridge`). The test bundles the host alone and stubs the one
platform module it needs (`tests/e2e/preview-path-prefix.ts`).

## Licence

Apache-2.0 (`LICENSE`, `NOTICE`).
