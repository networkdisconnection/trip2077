// Checks that every local file referenced from site/ (HTML, CSS, JS, JSON) exists with the
// exact same case, every in-page #anchor has a target, vendored files match their SHA-256
// (tools/vendor.json), and every external URL answers 200. The requests say who they are
// (User-Agent trip2077-linkcheck/<version>); a site that refuses robots (401, 403, 429 or a
// challenge page) is listed for a person to open by hand, not counted as a failure.
// Usage: node tools/check-refs.mjs [--offline]      Exit code 1 on any failure.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const site = path.join(root, 'site');
const read = (rel) => fs.readFileSync(path.join(site, rel), 'utf8');
const offline = process.argv.includes('--offline');
const VERSION = '3.0'; // the site's version, as in pb_hooks/lib/routes.js (User-Agent trip2077/3.0)

/** @type {Map<string, Set<string>>} */ const local = new Map();
/** @type {Map<string, Set<string>>} */ const external = new Map();
/** @param {Map<string, Set<string>>} map @param {string} key @param {string} from */
const add = (map, key, from) => { if (!map.has(key)) map.set(key, new Set()); map.get(key)?.add(from); };
const isExternal = (u) => /^https?:\/\//.test(u);
const skip = (u) => /^(#|tel:|mailto:|data:|blob:|javascript:)/i.test(u);

/** Exact-case existence check, segment by segment (works on case-insensitive disks too). */
function existsExact(rel) {
  let dir = site;
  for (const seg of rel.split('/')) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory() || !fs.readdirSync(dir).includes(seg)) return false;
    dir = path.join(dir, seg);
  }
  return true;
}
/** Resolve a reference made from file `from` (relative to site/). */
const resolve = (from, ref) => (ref.startsWith('/') ? path.posix.normalize(ref.split(/[?#]/)[0]).slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(from), ref.split(/[?#]/)[0])));

// HTML: the site, verify.html (the page behind Cloudflare's check, linked from index.html) and
// the disclosure policy (nginx serves it at /security-policy, named by security.txt)
const html = read('index.html');
// and nginx's error pages (site/errors/, tools/build-errors.mjs: absolute paths, any URL can show them)
const PAGES = ['index.html', 'verify.html', 'security-policy.html', ...fs.readdirSync(path.join(site, 'errors')).filter((f) => f.endsWith('.html')).sort().map((f) => `errors/${f}`)];
for (const page of PAGES) {
  const src = read(page);
  const ids = new Set([...src.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const m of src.matchAll(/<(a|link|script|img|source)\b[^>]*?\s(href|src)="([^"]+)"[^>]*>/g)) {
    const [tag, , , url] = m;
    if (/rel="preconnect"/.test(tag)) continue; // an origin, not a resource
    if (url.startsWith('#') && url.length > 1 && !ids.has(url.slice(1))) add(local, `#${url.slice(1)} (missing anchor)`, page);
    if (skip(url)) continue;
    if (isExternal(url)) add(external, url, page);
    else if (url !== './' && url !== '/') add(local, resolve(page, url), page);
  }
}

// Link previews name their image by the public URL (scrapers need an absolute one; the public
// site sits behind Cloudflare's challenge): the file must be here
for (const m of html.matchAll(/<meta property="og:image" content="https?:\/\/[^/"]+\/([^"]+)">/g)) add(local, m[1], 'index.html (og:image)');

// CSS: every local stylesheet the page links
const sheets = [...new Set(PAGES.map(read).flatMap((src) => [...src.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1])).filter((u) => !isExternal(u)).map((u) => (u.startsWith('/') ? u.slice(1) : u)))];
for (const css of sheets) {
  for (const m of read(css).matchAll(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/g)) {
    const url = m[2];
    if (skip(url)) continue;
    if (isExternal(url)) add(external, url, css);
    else add(local, resolve(css, url), css);
  }
}

// JS (own code only, js/ and its subfolders; vendored files are checked by their SHA-256)
for (const js of fs.readdirSync(path.join(site, 'js'), { recursive: true }).map(String).filter((f) => f.endsWith('.js')).sort().map((f) => `js/${f.replaceAll('\\', '/')}`)) {
  const src = read(js);
  for (const m of src.matchAll(/\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]/g)) add(local, resolve(js, m[1]), js);
  // import('./x.js'): dynamic imports, and JSDoc type imports (types.js is only used that way)
  for (const m of src.matchAll(/\bimport\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) add(local, resolve(js, m[1]), js);
  // new URL('../x', import.meta.url): relative to the script
  for (const m of src.matchAll(/new URL\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g)) add(local, resolve(js, m[1]), js);
  // literal paths are relative to the page (index.html), not to the script
  for (const m of src.matchAll(/['"`]((?:vendor|data|img|css|js)\/[\w./-]+\.[a-z0-9]+)['"`]/g)) add(local, m[1], js);
  for (const m of src.matchAll(/https:\/\/[^\s'"`<>)]+/g)) {
    const url = m[0];
    if (url.includes('${')) continue; // template, expanded below
    if (url === 'https://tiles.openfreemap.org') continue; // base used in templates
    add(external, url, js);
  }
}

// The web app manifest's icons
for (const ic of JSON.parse(read('manifest.webmanifest')).icons ?? []) add(local, resolve('manifest.webmanifest', ic.src), 'manifest.webmanifest');

// The service worker (registered by js/pwa.js) and every file it precaches (tools/build-sw.mjs)
add(local, 'sw.js', 'js/pwa.js (serviceWorker.register)');
for (const m of read('sw.js').matchAll(/\['(\/[^']*)', '[0-9a-f]{64}'\]/g)) add(local, m[1] === '/' ? 'index.html' : m[1].slice(1), 'sw.js (precache)');

// Trip data: the last export of the PocketBase record (seed/trip.json). Photos uploaded from
// the editor are served by PocketBase (/api/files/…), not from site/: tools/export-trip.mjs
// checks those against the running site.
const tripText = fs.readFileSync(path.join(root, 'seed/trip.json'), 'utf8');
const trip = JSON.parse(tripText);
for (const [id, p] of Object.entries(trip.places)) {
  for (const img of p.img ?? []) if (!img.startsWith('/api/')) add(local, `img/${img}.webp`, `seed/trip.json places.${id}.img`);
  add(external, `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.q || p.name)}`, `Google Maps link for places.${id}`);
}
for (const s of trip.todo) for (const g of s.groups) for (const it of g.items) for (const [, url] of it.links ?? []) add(external, url, `seed/trip.json todo ${it.id}`);
for (const m of tripText.matchAll(/"(https?:\/\/[^"]+)"/g)) add(external, m[1], 'seed/trip.json');

// Map endpoints built at runtime from the OpenFreeMap base
add(external, 'https://tiles.openfreemap.org/planet', 'js/map.js (TileJSON)');
add(external, 'https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf', 'js/map.js (glyphs)');

// Vendored files: exact bytes recorded in tools/vendor.json
const vendor = JSON.parse(fs.readFileSync(path.join(root, 'tools/vendor.json'), 'utf8')).files;
let vendorBad = 0;
for (const [rel, { sha256 }] of Object.entries(vendor)) {
  const file = path.join(site, rel);
  const got = fs.existsSync(file) ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : 'missing';
  if (got !== sha256) { vendorBad += 1; console.log(`  VENDOR ${rel}: sha256 ${got} != ${sha256}`); }
}
console.log(`vendored files: ${Object.keys(vendor).length}, ${vendorBad ? `${vendorBad} changed` : 'all match tools/vendor.json'}`);

// Files nobody references
const all = [];
const walk = (dir) => { for (const e of fs.readdirSync(path.join(site, dir), { withFileTypes: true })) { const rel = dir ? `${dir}/${e.name}` : e.name; if (e.isDirectory()) walk(rel); else all.push(rel); } };
walk('');
// entry points nothing links to: the page, the policy (nginx's /security-policy), favicon.ico (browsers ask for it)
const orphans = all.filter((f) => !local.has(f) && !/^(index\.html|security-policy\.html|favicon\.ico|errors\/.*|vendor\/.*(LICENSE|OFL).*)$/.test(f));

let bad = vendorBad;
console.log(`local references: ${local.size}`);
for (const [ref, from] of local) {
  if (ref.startsWith('#')) { bad += 1; console.log(`  MISSING ${ref} <- ${[...from].join(', ')}`); continue; }
  if (!existsExact(ref)) { bad += 1; console.log(`  MISSING ${ref} <- ${[...from].join(', ')}`); }
}
console.log(`unreferenced files: ${orphans.length ? orphans.join(', ') : 'none'}`);

if (!offline) {
  // TileJSON gives the real tile URL template; check one tile in central Bangkok too.
  try {
    const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json();
    const tile = String(tj.tiles?.[0] ?? '').replace('{z}', '14').replace('{x}', '12761').replace('{y}', '7547');
    if (tile) add(external, tile, 'TileJSON tiles[0] (z14 Bangkok)');
  } catch { /* reported by the TileJSON check itself */ }

  const UA = `trip2077-linkcheck/${VERSION}`;
  // what a site shows robots it will not serve: a challenge or "are you human" page
  const BLOCKED_PAGE = /<title>[^<]*(Just a moment|Attention Required|Access denied|Verify you are human|unusual traffic)/i;
  const BLOCKED_URL = /\/sorry\/|captcha|challenge/i;
  const urls = [...external.keys()];
  console.log(`external URLs: ${urls.length} (User-Agent ${UA})`);
  /** @type {{ url: string, status: number, final: string, blocked: string }[]} */
  const results = [];
  for (const url of urls) {
    try {
      const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(20000) });
      const body = await res.text();
      const final = res.url !== url ? res.url : '';
      const blocked = [401, 403, 429].includes(res.status) ? `HTTP ${res.status}`
        : res.headers.get('cf-mitigated') === 'challenge' ? 'Cloudflare challenge'
          : BLOCKED_URL.test(final) || BLOCKED_PAGE.test(body.slice(0, 20000)) ? 'challenge page' : '';
      results.push({ url, status: res.status, final, blocked });
    } catch (err) {
      results.push({ url, status: 0, final: String(err instanceof Error ? err.message : err), blocked: '' });
    }
    if (url.includes('google.com/maps')) await new Promise((r) => setTimeout(r, 400));
  }
  let manual = 0;
  for (const r of results) {
    const ok = r.status === 200 && !r.blocked;
    if (r.blocked) manual += 1;
    else if (!ok) bad += 1;
    console.log(`  ${ok ? 'OK    ' : r.blocked ? 'MANUAL' : 'BAD   '} ${r.status} ${r.url}${r.final ? `  -> ${r.final}` : ''}${r.blocked ? `  (${r.blocked}: open it by hand)` : ''}`);
  }
  if (manual) console.log(`要人工確認（不算失敗）：${manual} 個網址擋下連結檢查（401／403／429 或驗證頁），請用瀏覽器打開確認`);
}
console.log(bad ? `FAILED: ${bad} problem(s)` : 'all references OK');
process.exit(bad ? 1 : 0);
