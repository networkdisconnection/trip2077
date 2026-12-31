// The service worker's precache (site/sw.js, README 離線): every file of the site itself with its
// SHA-256, written between the <precache> markers in site/sw.js, and a version made from them.
// Any change to any of these files changes sw.js, so browsers see a new version; the service
// worker checks each file it downloads against its SHA-256, so one version never mixes with
// another. index.html carries the version itself (data-sw on <html>): its hash leaves that stamp
// out, and the service worker checks it by the stamp (an HTML page can be changed on the way, e.g.
// a script a proxy adds; the other files are checked byte for byte), and a page can tell which
// version it is. Run it after changing anything in site/ (npm run check fails while it is stale).
// Usage: node tools/build-sw.mjs [--check]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const site = path.join(root, 'site');
const SW = path.join(site, 'sw.js');
const check = process.argv.includes('--check');

// The site itself: the page, its code and styles, fonts, icons, MapLibre's stylesheet and the rail
// lines. Not here: MapLibre's code and worker (about 440 KB: kept the first time the map loads, in
// sw.js's own cache), images (the place photos and the home backgrounds are kept once shown, like
// photos), og.png (link previews), licence texts, verify.html with its stylesheet and script (that
// page must always reach the network), sw.js itself, and what is there for security researchers,
// not the app: security.txt, the PGP key, the disclosure policy and its stylesheet (README 安全設定),
// and favicon.ico (sw.js leaves all of these to the network even if they were listed here); the
// error pages (site/errors/, nginx's own) and their stylesheet.
const RULES = [
  /^index\.html$/,
  /^css\/(?!(?:verify|policy|errors)\.css$)[\w-]+\.css$/,
  /^js\/(?!verify\.js$)[\w/-]+\.js$/,
  /^vendor\/fonts\/fonts\.css$/,
  /^vendor\/fonts\/[\w-]+\/[\w-]+\.woff2$/,
  /^vendor\/maplibre-gl-[\d.]+\/maplibre-gl\.css$/,
  /^vendor\/trip-validate\/[\w-]+\.js$/,
  /^data\/[\w-]+\.json$/,
  /^favicon\.svg$/,
  /^manifest\.webmanifest$/,
  /^icons\/[\w-]+\.png$/,
];

const STAMP = / data-sw="[0-9a-f]*"/;
const INDEX = path.join(site, 'index.html');
const files = fs.readdirSync(site, { recursive: true }).map((f) => String(f).replaceAll('\\', '/'))
  .filter((f) => RULES.some((r) => r.test(f)) && fs.statSync(path.join(site, f)).isFile()).sort();
/** @param {string} f */
const bytes = (f) => (f === 'index.html' ? Buffer.from(fs.readFileSync(INDEX, 'utf8').replace(STAMP, '')) : fs.readFileSync(path.join(site, f)));
const list = files.map((f) => [f === 'index.html' ? '/' : `/${f}`, crypto.createHash('sha256').update(bytes(f)).digest('hex')]);
const version = crypto.createHash('sha256').update(JSON.stringify(list)).digest('hex').slice(0, 12);
const html = fs.readFileSync(INDEX, 'utf8');
const stamped = html.replace(STAMP, '').replace(/<html\b([^>]*)>/, `<html$1 data-sw="${version}">`);
const block = [
  '// <precache> written by tools/build-sw.mjs (npm run build:sw): do not edit by hand',
  `const VERSION = '${version}';`,
  '/** @type {[string, string][]} path, SHA-256 */',
  'const PRECACHE = [',
  ...list.map(([p, h]) => `  ['${p}', '${h}'],`),
  '];',
  '// </precache>',
].join('\n');

const src = fs.readFileSync(SW, 'utf8');
const re = /\/\/ <precache>[\s\S]*?\/\/ <\/precache>/;
if (!re.test(src)) { console.error('site/sw.js: no <precache> … </precache> block'); process.exit(1); }
const next = src.replace(re, block);
if (check) {
  if (next !== src || stamped !== html) { console.error(`site/sw.js / index.html: the precache or the version stamp is out of date (version ${version} for the files now): run npm run build:sw`); process.exit(1); }
  console.log(`site/sw.js: precache up to date (${list.length} files, version ${version}, index.html stamped)`);
} else {
  fs.writeFileSync(SW, next);
  fs.writeFileSync(INDEX, stamped);
  console.log(`site/sw.js: ${list.length} files, version ${version}; index.html stamped`);
}
