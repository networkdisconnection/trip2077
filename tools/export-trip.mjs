// Exports the trip as PocketBase has it now to seed/trip.json, so it can be committed.
// The API gives visitors only the public copy (pb_hooks/lib/public.js), so the full trip comes
// from the file `pocketbase trip-export` writes (pb_data/trip-export.json, deleted once read).
// Checks it the way npm run check does, checks that every uploaded photo answers 200, then
// writes the file in a stable layout (records without nested objects on one line, so a change
// shows up as a small diff).
// Usage: docker compose exec pocketbase /pb/pocketbase trip-export
//        node tools/export-trip.mjs [--from pb_data/trip-export.json] [--url http://192.168.1.10:2077] [--check]
//   --check: compare with seed/trip.json field by field instead of writing; exit 1 if different
//   --url: where the uploaded photos are checked
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './validate-data.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const base = (opt('--url') || process.env.TRIP_URL || 'http://192.168.1.10:2077').replace(/\/+$/, '');
const checkOnly = args.includes('--check');
const file = path.join(root, 'seed/trip.json');

const isPrim = (v) => v === null || typeof v !== 'object';
const inline = (v) => {
  if (Array.isArray(v)) return `[${v.map(inline).join(', ')}]`;
  if (!isPrim(v)) {
    const e = Object.entries(v);
    return e.length ? `{ ${e.map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(', ')} }` : '{}';
  }
  return JSON.stringify(v);
};
/** a record: an object whose values are primitives or arrays without objects in them */
const leaf = (v) => !Array.isArray(v) && !isPrim(v) && Object.values(v).every((x) => isPrim(x) || (Array.isArray(x) && x.every((y) => isPrim(y) || (Array.isArray(y) && y.every(isPrim)))));
const format = (v, ind) => {
  if (isPrim(v)) return JSON.stringify(v);
  const one = inline(v);
  if (leaf(v) || (Array.isArray(v) && v.every(isPrim)) || one.length + ind.length <= 100) return one;
  const next = `${ind}  `;
  if (Array.isArray(v)) return `[\n${v.map((x) => next + format(x, next)).join(',\n')}\n${ind}]`;
  return `{\n${Object.entries(v).map(([k, x]) => `${next}${JSON.stringify(k)}: ${format(x, next)}`).join(',\n')}\n${ind}}`;
};
/** Top-level sections are separated by a blank line. */
export const formatTrip = (data) => `{\n${Object.entries(data).map(([k, x]) => `  ${JSON.stringify(k)}: ${format(x, '  ')}`).join(',\n\n')}\n}\n`;

/** First differences between two JSON values, including object key order. */
function diff(a, b, at = '', out = []) {
  if (out.length >= 20) return out;
  const t = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
  if (t(a) !== t(b)) { out.push(`${at || '/'}: ${t(a)} != ${t(b)}`); return out; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) out.push(`${at}: ${a.length} items != ${b.length}`);
    a.slice(0, b.length).forEach((x, i) => diff(x, b[i], `${at}/${i}`, out));
  } else if (!isPrim(a)) {
    if (Object.keys(a).join('\u0000') !== Object.keys(b).join('\u0000')) out.push(`${at || '/'}: keys ${Object.keys(a).join(',')} != ${Object.keys(b).join(',')}`);
    for (const k of Object.keys(a)) if (Object.hasOwn(b, k)) diff(a[k], b[k], `${at}/${k}`, out);
  } else if (a !== b) out.push(`${at}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
  return out;
}

const from = path.resolve(root, opt('--from') || 'pb_data/trip-export.json');
if (!fs.existsSync(from)) {
  console.error(`${path.relative(root, from)} is missing: run docker compose exec pocketbase /pb/pocketbase trip-export first`);
  process.exit(1);
}
const age = Date.now() - fs.statSync(from).mtimeMs;
const text = fs.readFileSync(from, 'utf8');
fs.rmSync(from, { force: true }); // the full trip does not stay around
if (age > 15 * 60000) {
  console.error(`${path.relative(root, from)} is ${Math.round(age / 60000)} minutes old: run trip-export again`);
  process.exit(1);
}
const rec = JSON.parse(text);
const data = rec.data;
if (data?.public === true || text.includes('█')) {
  console.error('this is the public copy of the trip (masked), not the stored one: use pocketbase trip-export');
  process.exit(1);
}

const { errors, warnings } = validate(data);
for (const w of warnings) console.warn(`WARN  ${w}`);
for (const e of errors) console.error(`ERROR ${e}`);
// photos uploaded from the editor live in PocketBase
let missing = 0;
for (const [id, p] of Object.entries(data.places ?? {})) {
  for (const img of p.img ?? []) {
    if (!img.startsWith('/api/')) continue;
    const r = await fetch(`${base}${img}`, { method: 'HEAD', signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!r || r.status !== 200) { missing += 1; console.error(`ERROR 地點 ${id}：照片 ${img} 回應 ${r ? r.status : '無'}`); }
  }
}
if (errors.length || missing) {
  console.error(`not exported: ${errors.length + missing} problem(s) in the trip record (version ${rec.updated})`);
  process.exit(1);
}

if (checkOnly) {
  const seed = JSON.parse(fs.readFileSync(file, 'utf8'));
  const d = diff(seed, data);
  if (d.length) {
    console.error(`seed/trip.json differs from the trip record (version ${rec.updated}):\n  ${d.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`seed/trip.json matches the trip record field by field (version ${rec.updated})`);
} else {
  const text = formatTrip(data);
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  fs.writeFileSync(file, text);
  console.log(`${before === text ? 'unchanged' : 'wrote'} seed/trip.json (version ${rec.updated}, ${Buffer.byteLength(text)} bytes)`);
}
