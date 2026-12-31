// Self-hosted web fonts for the Latin HUD labels and headings. Downloads what Google Fonts serves a
// current browser for the families below — the same woff2 files and the same @font-face rules,
// split by unicode-range — keeps the weights in CSS_URL and the subsets in FAMILIES (the page's
// Latin text needs only "latin"; Chinese is set in the system fonts, --f-zh in site/css/style.css),
// writes them into site/vendor/fonts/ with site/vendor/fonts/fonts.css, adds each family's licence
// (OFL.txt from github.com/google/fonts) and records every file's SHA-256 in tools/vendor.json
// (checked by tools/check-refs.mjs). font-display: optional, so text never moves when a font
// arrives late; site/index.html preloads the files the first screen uses.
// Nothing is loaded from Google when the page runs.
// Usage: node tools/build-fonts.mjs      needs the network; rewrites site/vendor/fonts/
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const OUT = 'vendor/fonts'; // relative to site/
const outDir = path.join(root, 'site', OUT);
const CSS_URL = 'https://fonts.googleapis.com/css2?family=Rajdhani:wght@600;700&family=Share+Tech+Mono&display=optional';
// A current browser gets woff2 split by unicode-range; other user agents may get whole fonts.
const UA = 'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
/**
 * Google Fonts family → folder name, folder in github.com/google/fonts/ofl, and the subsets kept
 * (Google's names: latin, latin-ext, …; the others are not downloaded).
 * @type {Record<string, { slug: string, ofl: string, subsets: string[] }>}
 */
const FAMILIES = {
  Rajdhani: { slug: 'rajdhani', ofl: 'rajdhani', subsets: ['latin'] },
  'Share Tech Mono': { slug: 'share-tech-mono', ofl: 'sharetechmono', subsets: ['latin'] },
};

/**
 * GET with a timeout and three tries.
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
async function get(url) {
  for (let i = 1; ; i += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (i >= 3) throw new Error(`${url}: ${err instanceof Error ? err.message : err}`, { cause: err });
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

/**
 * Run `fn` over `items`, `n` at a time.
 * @template T, R
 * @param {T[]} items
 * @param {number} n
 * @param {(item: T) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
async function pool(items, n, fn) {
  /** @type {R[]} */
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const k = next;
      next += 1;
      out[k] = await fn(items[k]);
    }
  }));
  return out;
}

const sha256 = (/** @type {Buffer | string} */ data) => crypto.createHash('sha256').update(data).digest('hex');

// 1. Google's CSS: one @font-face per family × weight × slice; a comment names the named subsets
const css = (await get(CSS_URL)).toString('utf8');
/** @typedef {{ label: string, family: string, style: string, weight: string, display: string, url: string, range: string }} Face */
/** @type {Face[]} */
const served = [];
for (const m of css.matchAll(/(?:\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*\{([^}]*)\}/g)) {
  const body = m[2];
  const prop = (/** @type {string} */ name) => {
    const v = new RegExp(`(?:^|;)\\s*${name}:\\s*([^;]+);`).exec(body)?.[1].trim();
    if (!v) throw new Error(`@font-face without ${name}:\n${body}`);
    return v;
  };
  const src = /^url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.woff2)\) format\('woff2'\)$/.exec(prop('src'));
  if (!src) throw new Error(`unexpected src: ${prop('src')}`);
  served.push({
    label: m[1] ?? '',
    family: prop('font-family').replace(/^'(.*)'$/, '$1'),
    style: prop('font-style'),
    weight: prop('font-weight'),
    display: prop('font-display'),
    url: src[1],
    range: prop('unicode-range'),
  });
}
if (!served.length) throw new Error(`no @font-face in ${CSS_URL}`);
// a family asked for in CSS_URL but missing from FAMILIES stops the build (it would be left out)
for (const f of served) if (!FAMILIES[f.family]) throw new Error(`family not in FAMILIES: ${f.family}`);
// only the subsets in FAMILIES, in Google's order; each family must still have every one of them
const faces = served.filter((f) => FAMILIES[f.family]?.subsets.includes(f.label));
for (const [family, { subsets }] of Object.entries(FAMILIES)) {
  for (const sub of subsets) if (!faces.some((f) => f.family === family && f.label === sub)) throw new Error(`${family}: no ${sub} subset in ${CSS_URL}`);
}

// 2. A local name per file. CJK slices are numbered in the file name (….12.woff2); the named
// subsets (latin, latin-ext, …) are named in the comment. A variable font serves every weight
// from the same file, so the weight is only part of the name when the file is one weight's.
/** @type {Map<string, { family: string, weights: Set<string>, label: string }>} */
const files = new Map();
for (const f of faces) {
  const slice = /\.(\d+)\.woff2$/.exec(f.url)?.[1];
  const label = slice ?? f.label;
  if (!label) throw new Error(`no slice number or subset name for ${f.url}`);
  const known = files.get(f.url);
  if (known && (known.family !== f.family || known.label !== label)) throw new Error(`${f.url} is used for two different slices`);
  if (known) known.weights.add(f.weight);
  else files.set(f.url, { family: f.family, weights: new Set([f.weight]), label });
}
/** @type {Map<string, string>} gstatic URL → path relative to site/vendor/fonts */
const local = new Map();
/** @type {Map<string, string>} family → its folder (slug-version) */
const folders = new Map();
for (const [url, { family, weights, label }] of files) {
  const version = /\/s\/[^/]+\/(v\d+)\//.exec(url)?.[1];
  if (!version) throw new Error(`no version in ${url}`);
  const folder = `${FAMILIES[family].slug}-${version}`;
  if (folders.has(family) && folders.get(family) !== folder) throw new Error(`${family} comes in two versions`);
  folders.set(family, folder);
  const name = `${folder}/${weights.size > 1 ? label : `${[...weights][0]}-${label}`}.woff2`;
  if ([...local.values()].includes(name)) throw new Error(`two files would both be ${name}`);
  local.set(url, name);
}

// 3. Download the fonts and the licences into a clean folder
fs.rmSync(outDir, { recursive: true, force: true });
/** @type {Map<string, { from: string, data: Buffer }>} path relative to site/ → source and bytes */
const written = new Map();
await pool([...local], 8, async ([url, name]) => {
  const data = await get(url);
  if (data.subarray(0, 4).toString('latin1') !== 'wOF2') throw new Error(`${url} is not a woff2 file`);
  written.set(`${OUT}/${name}`, { from: url, data });
});
for (const [family, folder] of folders) {
  const url = `https://raw.githubusercontent.com/google/fonts/main/ofl/${FAMILIES[family].ofl}/OFL.txt`;
  const data = await get(url);
  if (!data.toString('utf8').includes('SIL OPEN FONT LICENSE')) throw new Error(`${url} is not the OFL`);
  written.set(`${OUT}/${folder}/OFL.txt`, { from: url, data });
}

// 4. The stylesheet: Google's rules in Google's order, pointing at the local files
const versions = [...folders].map(([family, folder]) => `${family} ${folder.slice(folder.lastIndexOf('-') + 1)}`).join(', ');
const rules = faces.map((f) => [
  f.label ? `/* ${f.label} */\n` : '',
  '@font-face {\n',
  `  font-family: '${f.family}';\n`,
  `  font-style: ${f.style};\n`,
  `  font-weight: ${f.weight};\n`,
  `  font-display: ${f.display};\n`,
  `  src: url(${local.get(f.url)}) format('woff2');\n`,
  `  unicode-range: ${f.range};\n`,
  '}\n',
].join(''));
const kept = Object.entries(FAMILIES).map(([family, { subsets }]) => `${family}: ${subsets.join(', ')}`).join('; ');
const sheet = `/* Self-hosted web fonts (${versions}), generated by tools/build-fonts.mjs: the woff2 files
   and @font-face rules Google Fonts serves for
   ${CSS_URL}
   Only these subsets are kept (unicode-range; other characters fall back): ${kept}.
   Chinese is set in the system fonts. SIL Open Font License 1.1: OFL.txt in each folder.
   Do not edit; run npm run build:fonts. */
${rules.join('')}`;
written.set(`${OUT}/fonts.css`, { from: `tools/build-fonts.mjs (Google Fonts css2: ${versions})`, data: Buffer.from(sheet, 'utf8') });

for (const [rel, { data }] of written) {
  const file = path.join(root, 'site', rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

// 5. tools/vendor.json: the font entries are replaced, the others kept as they are
const vendorFile = path.join(root, 'tools/vendor.json');
/** @type {{ comment: string, files: Record<string, { from: string, sha256: string }> }} */
const vendor = JSON.parse(fs.readFileSync(vendorFile, 'utf8'));
const keep = Object.entries(vendor.files).filter(([rel]) => !rel.startsWith(`${OUT}/`));
const fonts = [...written].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })).map(([rel, { from, data }]) => [rel, { from, sha256: sha256(data) }]);
const lines = [...keep, ...fonts].map(([k, v]) => `    ${JSON.stringify(k)}: { "from": ${JSON.stringify(v.from)}, "sha256": ${JSON.stringify(v.sha256)} }`);
fs.writeFileSync(vendorFile, `{\n  "comment": ${JSON.stringify(vendor.comment)},\n  "files": {\n${lines.join(',\n')}\n  }\n}\n`);

let total = 0;
for (const [family, folder] of folders) {
  const mine = [...written].filter(([rel]) => rel.startsWith(`${OUT}/${folder}/`) && rel.endsWith('.woff2'));
  const bytes = mine.reduce((s, [, { data }]) => s + data.length, 0);
  total += bytes;
  console.log(`${family}: ${mine.length} files, ${(bytes / 1024).toFixed(0)} KiB in site/${OUT}/${folder}/`);
}
console.log(`${faces.length} @font-face rules in site/${OUT}/fonts.css (${(Buffer.byteLength(sheet) / 1024).toFixed(0)} KiB); ${local.size} font files, ${(total / 1024 / 1024).toFixed(1)} MiB; ${written.size} entries in tools/vendor.json`);
