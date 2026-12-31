// Checks the public copy of seed/trip.json (pb_hooks/lib/public.js, what visitors who are not
// logged in get): no hotel name, address, phone, id, flight number or airline anywhere in it, no
// flight times in the flight fields, every reference still resolving, and the legs visitors see
// starting and ending where the full data says. The site's own files are served to everyone too:
// none of them may hold those words, or a time only the full trip has, either (a code comment or an
// example counts; tools/private-words.mjs).
// Exit code 1 on any failure.
// Usage: node tools/check-public.mjs [file]      default: seed/trip.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tripLegs } from '../site/js/legs.js';
import { pbLib } from './pb-lib.mjs';
import { findPrivate, hint, privateWords } from './private-words.mjs';
import { siteTextFiles } from './site-files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const file = path.resolve(root, process.argv[2] || 'seed/trip.json');
const pub = /** @type {{ publicTrip: (t: unknown, legs: typeof tripLegs) => any, secretWords: (t: unknown) => string[], MASK_TIME: string }} */ (pbLib(root, 'public'));

const full = JSON.parse(fs.readFileSync(file, 'utf8'));
const t = pub.publicTrip(full, tripLegs);
const json = JSON.stringify(t).toLowerCase();
/** @type {string[]} */
const errors = [];

// the editors' Thai of the private strings stays out of it whole
if ('i18n' in t) errors.push('the public copy still has i18n (the editors\' Thai of hotels and flights)');

// nothing that names or locates the hotels, or names the flights
for (const w of pub.secretWords(full)) if (json.includes(w.toLowerCase())) errors.push(`still in the public copy: ${w}`);
for (const id of full.stays) {
  const p = full.places[id];
  if (p?.ll && json.includes(String(p.ll[0])) && json.includes(String(p.ll[1]))) errors.push(`position of ${id} still in the public copy`);
  for (const v of Object.values(full.stayInfo[id] || {})) if (typeof v === 'string' && v.length > 5 && json.includes(v.toLowerCase()) && !full.cities[v]) errors.push(`stayInfo text of ${id} still in the public copy: ${v.slice(0, 30)}`);
}
for (const f of t.flights) if (/\d/.test(f.code + f.from.time + f.to.time + f.dur) || f.details.length) errors.push(`flight ${f.dir} still has numbers or details`);
for (const k of ['depart', 'returnDepart', 'returnArrive']) if (/\d/.test(t.meta[k])) errors.push(`meta.${k} still has a time`);
for (const d of t.days) for (const it of d.items) if (it.m === 'FLIGHT' && it.t && it.t !== pub.MASK_TIME) errors.push(`D${d.n} flight time ${it.t} still shown`);

// references, and ids the browser keys check marks by
for (const d of t.days) {
  if (d.base && !t.places[d.base]) errors.push(`D${d.n}: base ${d.base} is not a place`);
  for (const it of d.items) for (const k of ['p', 'from', 'to']) if (it[k] && !t.places[it[k]]) errors.push(`D${d.n}: ${k} ${it[k]} is not a place`);
}
const todoIds = t.todo.flatMap((/** @type {any} */ s) => s.groups.flatMap((/** @type {any} */ g) => g.items.map((/** @type {any} */ i) => i.id)));
if (new Set(todoIds).size !== todoIds.length) errors.push('to-do ids are not unique in the public copy');

// moves at a hotel are flagged; every other leg is the same as in the full data
const end = (/** @type {any} */ pt) => (pt ? pt.place || pt.st || '?' : '-');
const fullLegs = new Map(tripLegs(full).map((l) => [`${l.day}:${l.idx}`, l]));
let shown = 0;
for (const l of tripLegs(t)) {
  if (t.days[l.day - 1].items[l.idx].atStay) continue;
  shown += 1;
  const f = fullLegs.get(`${l.day}:${l.idx}`);
  if (!f || f.key !== l.key || end(f.a) !== end(l.a) || end(f.b) !== end(l.b)) errors.push(`D${l.day} #${l.idx}: visitors' leg ${end(l.a)}→${end(l.b)} is not the full data's ${end(f?.a)}→${end(f?.b)}`);
}

// the site's own files (HTML, code, styles, data): served to every visitor
const words = privateWords(root, full, t);
let siteFiles = 0;
for (const f of siteTextFiles(root)) {
  siteFiles += 1;
  fs.readFileSync(path.join(root, 'site', f), 'utf8').split('\n').forEach((line, i) => {
    for (const w of findPrivate(line, words)) errors.push(`site/${f}:${i + 1} (served to everyone) holds a private word: ${hint(w)}`);
  });
}

for (const e of errors) console.error(`ERROR ${e}`);
const flagged = t.days.reduce((n, /** @type {any} */ d) => n + d.items.filter((/** @type {any} */ it) => it.atStay).length, 0);
console.log(`public copy of ${path.relative(root, file)}: ${errors.length} problem(s); ${flagged} moves at a hotel without a line, ${shown} legs as in the full data; ${siteFiles} site files searched for ${words.names.length} private names and ${words.times.length} times`);
process.exit(errors.length ? 1 : 0);
