# AGENTS.md

How we work is written down once, in the compiler repository: **https://github.com/fsharp-wasm/fsharp-wasm/blob/develop/AGENTS.md**. Read it first; it applies here. What matters most:

- **The compiler comes first**: a fault found while building on the stack is fixed in the compiler (fsharp-wasm), never worked around here; this repository is written the natural way.
- Work on `develop`; `main` takes changes by pull request only (2026-12-19; section 5 of the central file); never rewrite pushed history.
- Author and committer **Sascha Dewald** (the git identity of the machine), with the `Co-Authored-By` trailer.
- Do not write it twice: look for what exists in a lower layer first.
- Claims are measured and dated; answers to the maintainer are in German; code, comments and commits in English.
- Nothing outward-facing (deploy, release, pull request, issue) without his go.

This repository: Lumen, a breakout game, in two versions that the site shows side by side and labels: the **WasmGC scene graph version** at the root (`game/`: `Sim.step` as a pure step function, the shell of `FSharp.Gui`, the scene graph of `FSharp.Graphics`, the runtime's canvas host; page `web/`, checks `tests/e2e/scene.mjs`) comes first, the **JS version** at `/js/` (`wasm/Lumen.fs` compiled to WebAssembly GC, hosted by JavaScript in `src/`; page `web/js/`, checks `tests/e2e/js.mjs` and `js-host.mjs`) is the benchmark of what the stack saves and stays (§13 of the central file). The JS version's module is committed as `public/lumen.wasm` because the host that served its first page has no F# compiler: `bash build/build.sh --publish` after a change of `wasm/`, and CI checks that the committed module is what the source compiles to. The scene graph version's module is built by CI (`bash build/compile.sh game/Lumen.Browser dist/scene`).
