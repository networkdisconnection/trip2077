// Checks the Thai translations (README 語言):
// - the page's own text: every tr('…') in site/js has its Thai in site/js/i18n-th.js, nothing
//   there is left over, and both sides have the same {placeholders};
// - the trip: site/data/i18n-th.json against the public copy of seed/trip.json
//   (pb_hooks/lib/public.js: what visitors get). The file is served to everyone, so it may hold
//   only the public copy's strings: every Thai text keeps the masks (█) of its Chinese and holds
//   none of the private words (hotel names and their Thai spellings, flight numbers, airlines).
//   Strings of the trip still without Thai, and translations no longer used, are listed as
//   warnings: the page shows those strings in Chinese.
// - the full trip (editors): the strings only it has (hotels, flights) take their Thai from the
//   trip's own i18n.th (PocketBase, never in the public copy); strings still without Thai there,
//   or translations it no longer needs, are warnings;
// - index.html: every bit of its own text is there in both languages;
// - punctuation: no Thai text (the three dictionaries, index.html's Thai) has Chinese punctuation
//   (「・」「」（）《》／＋): " · ", “ ”, ( ), / and + instead. What the code joins in template
//   literals is ESLint's part (THAI_PUNCT in eslint.config.js; site/js/i18n.js SEP, paren(), quote()).
// Exit code 1 on any error.
// Usage: node tools/i18n.mjs [--list]      --list: print the strings still without Thai (JSON)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tripLegs } from '../site/js/legs.js';
import { pbLib } from './pb-lib.mjs';
import { findPrivate, hint, privateWords } from './private-words.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (/** @type {string} */ f) => fs.readFileSync(path.join(root, f), 'utf8');
/** @type {string[]} */
const errors = [];
/** @type {string[]} */
const warnings = [];
// Han, and CJK punctuation (・ is U+30FB, in the Katakana block): such a string needs Thai
const CJK = /[\u3000-\u303f\u30fb\u3400-\u9fff\uff00-\uffef]/;

// --- the page's own text ---------------------------------------------------------------------
const { default: UI } = await import('../site/js/i18n-th.js');
/** @type {Map<string, string>} key → first file using it */
const used = new Map();
for (const f of fs.readdirSync(path.join(root, 'site/js'), { recursive: true }).map((x) => String(x).replaceAll('\\', '/')).filter((x) => x.endsWith('.js')).sort()) {
  // comments out first (block comments and whole comment lines): they may quote tr('…')
  const src = read(`site/js/${f}`).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const m of src.matchAll(/\btr\(\s*'((?:\\.|[^'\\])*)'/g)) if (!used.has(m[1])) used.set(m[1], f);
  for (const m of src.matchAll(/\btr\(\s*[`"]/g)) errors.push(`site/js/${f}: tr() takes a plain '…' string (npm run i18n reads them): ${src.slice(m.index ?? 0, (m.index ?? 0) + 40)}`);
}
const holes = (/** @type {string} */ s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
for (const [k, f] of used) {
  if (!CJK.test(k)) continue;
  if (!Object.hasOwn(UI, k)) errors.push(`site/js/${f}: tr('${k}') has no Thai in site/js/i18n-th.js`);
  else if (holes(UI[k]) !== holes(k)) errors.push(`site/js/i18n-th.js: '${k}' and its Thai have different placeholders`);
}
for (const k of Object.keys(UI)) if (!used.has(k)) errors.push(`site/js/i18n-th.js: '${k}' is not used by any tr() in site/js`);
// Thai has no 「・」「」（）《》／＋
const PUNCT = /[\u3000-\u303f\uff00-\uffef\u30fb]/;
const punct = (/** @type {string} */ where, /** @type {string} */ k) => errors.push(`${where}: the Thai of '${k.slice(0, 30)}' has Chinese punctuation (Thai uses " · ", “ ”, ( ), / and +)`);
for (const [k, v] of Object.entries(UI)) if (PUNCT.test(v)) punct('site/js/i18n-th.js', k);

// --- the trip ---------------------------------------------------------------------------------
const pub = /** @type {{ publicTrip: (t: unknown, legs: typeof tripLegs) => unknown }} */ (pbLib(root, 'public'));
const full = JSON.parse(read('seed/trip.json'));
const copy = pub.publicTrip(full, tripLegs);
// every string a visitor reads: whatever holds Chinese (ids and file names never do; a city
// or a way to the airport may sit under a key that elsewhere holds a code)
/** @type {Set<string>} */
const needed = new Set();
const walk = (/** @type {unknown} */ v) => {
  if (typeof v === 'string') { if (CJK.test(v)) needed.add(v); return; }
  if (Array.isArray(v)) { for (const x of v) walk(x); return; }
  if (typeof v === 'object' && v !== null) for (const x of Object.values(v)) walk(x);
};
walk(copy);
/** @type {Record<string, unknown>} */
const dict = JSON.parse(read('site/data/i18n-th.json'));
const secrets = privateWords(root, full, copy);
const masks = (/** @type {string} */ s) => (s.match(/█+/g) || []).join(' ');
for (const [k, v] of Object.entries(dict)) {
  if (typeof v !== 'string' || !v.trim()) { errors.push(`site/data/i18n-th.json: '${k.slice(0, 30)}' has no Thai text`); continue; }
  for (const s of [k, v]) for (const w of findPrivate(s, secrets)) errors.push(`site/data/i18n-th.json (served to everyone) holds a private word: ${hint(w)}, in '${k.slice(0, 20)}…'`);
  if (masks(k) !== masks(v)) errors.push(`site/data/i18n-th.json: '${k.slice(0, 30)}' and its Thai do not have the same masks (█)`);
  if (PUNCT.test(v)) punct('site/data/i18n-th.json', k);
  if (/[\u3400-\u9fff]/.test(v)) warnings.push(`site/data/i18n-th.json: the Thai of '${k.slice(0, 30)}' still has Chinese`);
  if (!needed.has(k)) warnings.push(`site/data/i18n-th.json: '${k.slice(0, 40)}' is no longer in the trip (remove it)`);
}
const missing = [...needed].filter((s) => !Object.hasOwn(dict, s));
for (const s of missing) warnings.push(`no Thai yet (the page shows it in Chinese): ${s.slice(0, 60)}`);

// --- the full trip's own Thai (i18n.th: what only editors see) ----------------------------------
/** @type {Record<string, unknown>} */
const own = full.i18n?.th ?? {};
/** @type {Set<string>} */
const fullText = new Set();
const walkFull = (/** @type {unknown} */ v) => {
  if (typeof v === 'string') { if (CJK.test(v)) fullText.add(v); return; }
  if (Array.isArray(v)) { for (const x of v) walkFull(x); return; }
  if (typeof v === 'object' && v !== null) for (const [k, x] of Object.entries(v)) if (k !== 'i18n') walkFull(x);
};
walkFull(full);
for (const [k, v] of Object.entries(own)) {
  if (typeof v !== 'string' || !v.trim()) errors.push(`seed/trip.json i18n.th: '${k.slice(0, 30)}' has no Thai text`);
  else if (masks(k) !== masks(v)) errors.push(`seed/trip.json i18n.th: '${k.slice(0, 30)}' and its Thai do not have the same masks (█)`);
  if (typeof v === 'string' && PUNCT.test(v)) punct('seed/trip.json i18n.th', k);
  if (!fullText.has(k)) warnings.push(`seed/trip.json i18n.th: '${k.slice(0, 40)}' is no longer in the trip (remove it)`);
  else if (Object.hasOwn(dict, k)) warnings.push(`seed/trip.json i18n.th: '${k.slice(0, 40)}' is a public string (its Thai belongs in site/data/i18n-th.json)`);
}
const privateMissing = [...fullText].filter((s) => !Object.hasOwn(dict, s) && !Object.hasOwn(own, s));
for (const s of privateMissing) warnings.push(`no Thai yet for editors (trip i18n.th; the logged-in page shows it in Chinese): ${s.slice(0, 60)}`);

// --- index.html -------------------------------------------------------------------------------
const html = read('site/index.html');
const zh = (html.match(/data-l="zh"/g) || []).length;
const th = (html.match(/data-l="th"/g) || []).length;
if (zh !== th) errors.push(`site/index.html: ${zh} bits of text in Chinese (data-l="zh") but ${th} in Thai (data-l="th")`);
// each language's text says which language it is in (the switch shows the other language's name)
for (const m of html.matchAll(/data-l="th"(?![^>]*\blang=")/g)) errors.push(`site/index.html: data-l="th" without a lang attribute at ${m.index}`);
// its Thai text (an element in lang="th", with what is nested in it) and its Thai attributes
for (const m of html.matchAll(/<(\w+)\b(?=[^>]*\bdata-l="th")(?=[^>]*\blang="th")[^>]*>/g)) {
  const from = (m.index ?? 0) + m[0].length;
  const tags = new RegExp(`<${m[1]}\\b|</${m[1]}>`, 'g');
  tags.lastIndex = from;
  let depth = 1;
  let end = html.length;
  for (let t = tags.exec(html); t && depth; t = depth ? tags.exec(html) : null) { depth += t[0].startsWith('</') ? -1 : 1; end = t.index; }
  const text = html.slice(from, end).replace(/<[^>]*>/g, '').trim();
  if (PUNCT.test(text)) punct('site/index.html', text);
}
for (const m of html.matchAll(/data-th-(?:label|placeholder)="([^"]*)"/g)) if (PUNCT.test(m[1])) punct('site/index.html', m[1]);

if (process.argv.includes('--list')) { console.log(JSON.stringify({ public: missing, editors: privateMissing }, null, 1)); process.exit(0); }
for (const w of warnings) console.warn(`WARN  ${w}`);
for (const e of errors) console.error(`ERROR ${e}`);
console.log(`Thai: ${used.size} UI strings, ${Object.keys(dict).length} trip strings for ${needed.size} in the public copy (${missing.length} without Thai), ${Object.keys(own).length} more for editors (${privateMissing.length} without Thai), ${zh} bits of index.html in both languages; ${errors.length} error(s), ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
