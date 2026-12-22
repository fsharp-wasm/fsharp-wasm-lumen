// What a crawler or a link preview reads from the HTML of a page of the site before any script runs, and what a reader needs without one: the same for both versions of Lumen.
//   address   where the page is (below the path of the project page)      site   the root of the site, where the preview picture and the icon are
//   path      the page's place below the root ('' or 'js/')                name   what the structured data calls it
export const checkDocument = async (page, check, { address, site, path, name }) => {
  const html = await (await page.request.get(address)).text();
  const meta = (attr, key) => html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`))?.[1];
  const head = html.match(/<head[^>]*>([\s\S]*?)<\/head>/)[1];
  check('the content security policy is the first element of <head> (a <meta>: Pages sends no headers)', /^\s*<meta http-equiv="Content-Security-Policy"/.test(head) && !/'unsafe-inline'|'unsafe-eval'/.test(head), head.slice(0, 200));
  check('a language, a title and one h1 in the HTML', /<html lang="en">/.test(html) && /<title>[^<]{20,70}<\/title>/.test(html) && (html.match(/<h1[ >]/g) ?? []).length === 1);
  const description = meta('name', 'description') ?? '';
  check(`a description of a length a result can show (${description.length} characters)`, description.length >= 70 && description.length <= 160);
  const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? '';
  check('a canonical address: absolute, https, the page of the repository, and not the other version\'s', new RegExp(`^https://[^/]+/fsharp-wasm-lumen/${path}$`).test(canonical), canonical);
  const preview = `${canonical.slice(0, canonical.length - path.length)}card.png`;
  check('the Open Graph and Twitter tags are there and agree with it',
    meta('property', 'og:url') === canonical && meta('property', 'og:title') && meta('property', 'og:description') && meta('property', 'og:type') === 'website' &&
    meta('property', 'og:image') === preview && meta('property', 'og:image:alt') && meta('name', 'twitter:card') === 'summary_large_image');
  check('the page is indexed, and its title says which version it is: the JS version says so, the one at the root is the game', /index/.test(meta('name', 'robots') ?? '') && !/noindex/.test(html) && (path === '' ? !/JS version/.test(html.match(/<title>([^<]*)/)[1]) : /JS version/.test(html.match(/<title>([^<]*)/)[1])));
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? 'null');
  check('structured data: a VideoGame (JSON-LD) that names the page, the picture and the licence',
    ld?.['@type'] === 'VideoGame' && ld.name === name && ld.url === canonical && ld.image === preview && /apache/.test(ld.license) && ld.isAccessibleForFree === true && ld.programmingLanguage === 'F#', JSON.stringify(ld)?.slice(0, 200));
  check('the text a reader needs is in the HTML, not made by the script: how to play, what it needs, which version this is',
    /Play Lumen/.test(html) && /WebAssembly GC/.test(html) && /<noscript>/.test(html) && /<kbd>Space<\/kbd>/.test(html) && /<p class="edition">/.test(html) && /Two versions/.test(html));
  check('no figure of the text was left unfilled', !/\{\{/.test(html) && /\d+ lines/.test(html) && /[\d,]+ bytes/.test(html));
  const card = Buffer.from(await (await page.request.get(`${site}card.png`)).body());
  check('the preview picture is there and is 1200 x 630', card.subarray(1, 4).toString() === 'PNG' && card.readUInt32BE(16) === 1200 && card.readUInt32BE(20) === 630);
  check('the icon is there', (await page.request.get(`${site}favicon.svg`)).ok());
  return html;
};
