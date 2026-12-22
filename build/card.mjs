// Makes web/card.png (1200 x 630, what a link to the page shows) from the page at the root of the site (the WasmGC scene graph version): the title card of the game on its court.
//   node build/card.mjs          needs Playwright with Chromium
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve, launch } from "../lib/runtime/tests/e2e/lib.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const site = join(root, "dist/card-site");
execFileSync("node", [join(root, "build/site.mjs"), site, "--no-card"], { stdio: "inherit" });
const { server, base } = await serve(site);
const { browser, page } = await launch();
await page.setViewportSize({ width: 1200, height: 630 });
await page.goto(`${base}/?embed`);                                   // ?embed: without the bar of the platform
await page.waitForFunction(() => document.body.dataset.phase === "0", null, { timeout: 30000 });
await page.evaluate(() => { document.activeElement?.blur(); document.querySelector(".edition").hidden = true; });   // the card is the court: no focus ring, no line about the versions
await page.waitForTimeout(500);
await page.screenshot({ path: join(root, "web/card.png") });
await browser.close();
server.close();
console.log("web/card.png");
