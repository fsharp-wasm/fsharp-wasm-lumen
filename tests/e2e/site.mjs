// The site as GitHub Pages serves it: dist/site (build/site.mjs) copied below the path of the repository's project page and served from a static server.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from '../../lib/runtime/tests/e2e/lib.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const prefix = '/fsharp-wasm-lumen';

/** `site` is the address of the root of the site: the WasmGC scene graph version is there, the JS version at `${site}js/`. */
export const openSite = async () => {
  const served = `${root}dist/pages-e2e`;
  rmSync(served, { recursive: true, force: true });
  mkdirSync(`${served}${prefix}`, { recursive: true });
  cpSync(`${root}dist/site`, `${served}${prefix}`, { recursive: true });
  const { server, base } = await serve(served);
  return { server, base, site: `${base}${prefix}/` };
};
