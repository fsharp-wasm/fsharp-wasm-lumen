#!/usr/bin/env bash
# build.sh — compile the game to WebAssembly GC:  dist/Lumen.wasm
#
#   bash build/build.sh [--out dist] [--publish | --check]
#
#   --publish   copy the module to public/lumen.wasm (what the page fetches) and its text and interface to wasm/output/
#   --check     fail when public/lumen.wasm is not the module that wasm/Lumen.fs compiles to.  The module is committed because the host
#               that serves the page has no F# compiler; this is what keeps it from drifting from the source (the compiler is deterministic:
#               the same revision compiles the same bytes)
#
# The compiler is not part of this repository; first hit wins:
#   FSHARP_WASM_BIN   the self-contained `fsharp-wasm` executable of a release (it carries FSharp.Wasm.Core beside it)
#   FSHARP_WASM_DIR   a checkout of fsharp-wasm: its CLI runs through `dotnet run`, and needs FSHARP_COMPILER = the patched
#                     fsc.dll built from the checkout's vendor/fsharp (the compiler's README has the details)
# `wasm-tools` must be on the PATH.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist" MODE=""
while [[ $# -gt 0 ]]; do
  case $1 in
    --out) mkdir -p "$2"; OUT="$(cd "$2" && pwd)"; shift 2 ;;
    --publish|--check) MODE="${1#--}"; shift ;;
    *) echo "unknown argument: $1" >&2; exit 1 ;;
  esac
done
command -v wasm-tools >/dev/null || { echo "wasm-tools not found (cargo install wasm-tools)" >&2; exit 1; }

PROJECT="$ROOT/wasm"
mkdir -p "$OUT"
# a stale text or interface of an earlier build must not be taken for this one
rm -rf "$OUT/Lumen.wasm" "$OUT/Lumen.wat" "$OUT/wit"
if [[ -n "${FSHARP_WASM_BIN:-}" ]]; then
  "$FSHARP_WASM_BIN" "$PROJECT" --outDir "$OUT" --noCache
elif [[ -n "${FSHARP_WASM_DIR:-}" ]]; then
  dotnet run -c Release --project "$FSHARP_WASM_DIR/tools/FSharp.Wasm.Cli" -- "$PROJECT" --outDir "$OUT" --noCache
else
  echo "no compiler: set FSHARP_WASM_BIN (a release binary) or FSHARP_WASM_DIR (a fsharp-wasm checkout)" >&2
  exit 1
fi
wasm-tools validate "$OUT/Lumen.wasm" --features all
echo "built: $OUT/Lumen.wasm ($(wc -c < "$OUT/Lumen.wasm") bytes)"

case "$MODE" in
  publish)
    install -m644 "$OUT/Lumen.wasm" "$ROOT/public/lumen.wasm"
    install -m644 "$OUT/Lumen.wat" "$ROOT/wasm/output/Lumen.wat"
    install -m644 "$OUT/wit/lumen.wit" "$ROOT/wasm/output/wit/lumen.wit"
    echo "published: public/lumen.wasm, wasm/output/" ;;
  check)
    cmp -s "$OUT/Lumen.wasm" "$ROOT/public/lumen.wasm" \
      || { echo "public/lumen.wasm is not what wasm/Lumen.fs compiles to: bash build/build.sh --publish" >&2; exit 1; }
    echo "public/lumen.wasm is the module of wasm/Lumen.fs" ;;
esac
