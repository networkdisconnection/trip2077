// What a visitor who is not logged in can read (README 公開版; run it after every change to the
// data rules: collections, fields, hooks, custom APIs).
//   1. every collection's list / view / create / update / delete rule, read from PocketBase's
//      own database, and every custom API in pb_hooks;
//   2. each of them asked as a visitor (no log-in): only the collections opened on purpose may
//      answer with data (OPEN below), trip_revisions, editors and PocketBase's own collections
//      not at all;
//   3. every answer searched for the hotels' names, addresses and phones, flight numbers and
//      airlines, and booking, room and flight details (the private fields of seed/trip.json that
//      the public copy leaves out);
//   4. positions: a route that starts or ends within 300 m of a hotel fails; map markers that
//      close are listed for a person to decide; any other position at a hotel fails;
//   and between 2 and 3, what nginx answers from outside the home network (tools/nginx-checks.mjs):
//      only what the site sends gets through: every route of PocketBase's source and of pb_hooks,
//      filled in with every collection (names, ids, a record and a stored photo of each, from the
//      database), refused unless the site sends it; every spelling of the home-network-only paths
//      refused; what the site needs still answered (PocketBase's request log tells which got there).
// From outside, nginx stops the collections the site does not use before PocketBase sees the
// request, so step 2 there mostly meets nginx's 404; the rules themselves are read in step 1.
// Prints record ids, keys and metres, never coordinates. Exit code 1 on any failure.
// Usage: node tools/audit-public.mjs [base URL] [--db <data.db>] [--trip <trip.json>]
//   default http://192.168.1.10:2077 (the LAN address: the public URL's pages are behind
//   Cloudflare's challenge), pb_data/data.db, seed/trip.json (the full trip: names and positions
//   to look for)
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { judgeLog, nginxChecks, reachedPocketBase } from './nginx-checks.mjs';
import { hookRoutes } from './pb-routes.mjs';
import { tripLegs } from '../site/js/legs.js';
import { distM } from '../site/js/geo.js';
import { pbLib } from './pb-lib.mjs';
import { findPrivate, hint, privateWords } from './private-words.mjs';
import { siteTextFiles } from './site-files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : d; };
const dbFile = path.resolve(root, opt('--db', 'pb_data/data.db'));
const tripFile = path.resolve(root, opt('--trip', 'seed/trip.json'));
const BASE = (args[0] || 'http://192.168.1.10:2077').replace(/\/$/, '');
const UA = 'trip2077/3.0 (audit:public)';
const AT_M = 30; // closer than this: the hotel's own position

// Visitors may read these on purpose; everything else must give them nothing (README 公開版)
const OPEN = {
  trip: { view: 'the public copy (onRecordEnrich, lib/public.js)' },
  photos: { view: 'one photo by its id (the page shows them)' },
};
// Custom APIs that answer visitors on purpose
const OPEN_API = { '/api/trip/legs': 'routes of the legs away from the hotels (lib/routes.js legRoutes)' };
// PocketBase's own endpoints that are public by design
const PB_OPEN = { '/api/health': 'up or down only' };

/** @type {string[]} */
const failures = [];
/** @type {string[]} */
const decide = [];
const fail = (/** @type {string} */ s) => { failures.push(s); console.log(`  FAIL  ${s}`); };

// --- what must not show: from the full trip ---
const pub = pbLib(root, 'public');
const NEAR_M = /** @type {number} */ (pub.NEAR_STAY_M); // the distance /api/trip/legs keeps from the hotels
const { gpsIn } = pbLib(root, 'photo');
const full = JSON.parse(fs.readFileSync(tripFile, 'utf8'));
const publicCopy = pub.publicTrip(full, tripLegs);
const publicText = JSON.stringify(publicCopy).toLowerCase();
const words = privateWords(root, full, publicCopy);
const secrets = new Set(words.names);
// private fields: whatever of them the public copy does not show anyway (short or common text
// such as "7 kg" also appears elsewhere on purpose)
const privateText = [];
for (const id of full.stays) for (const [k, v] of Object.entries(full.stayInfo[id] || {})) if (k !== 'city' && k !== 'nights') privateText.push(...[v].flat());
for (const f of full.flights) {
  for (const [, v] of f.details) privateText.push(v);
  for (const end of [f.from, f.to]) privateText.push(end.place, end.term || '');
}
privateText.push(full.meta.depart, full.meta.returnDepart, full.meta.returnArrive);
// the editors' Thai of hotels and flights (trip i18n.th): never in a visitor's answer, except
// words the public copy's own Thai has too ("counter", "tax refund": site/data/i18n-th.json,
// which npm run i18n checks for private words)
const publicThai = fs.readFileSync(path.join(root, 'site/data/i18n-th.json'), 'utf8').toLowerCase();
privateText.push(...Object.values(full.i18n?.th ?? {}).filter((v) => !publicThai.includes(String(v).toLowerCase())));
for (const v of privateText) {
  const s = String(v ?? '').trim().toLowerCase();
  if (s.length >= 6 && !publicText.includes(s)) secrets.add(s);
}
const look = { names: [...secrets], times: words.times };
const stays = full.stays.map((/** @type {string} */ id) => ({ id, label: `${full.stayInfo[id]?.city || id} stay`, ll: full.places[id]?.ll })).filter((/** @type {{ ll?: number[] }} */ s) => s.ll);
/** @param {number[]} ll */
const nearest = (ll) => stays.map((/** @type {{ label: string, ll: [number, number] }} */ s) => ({ label: s.label, m: Math.round(distM(/** @type {[number, number]} */ (ll), s.ll)) })).sort((a, b) => a.m - b.m)[0];

// --- 1. rules and custom APIs ---
const db = new DatabaseSync(dbFile, { readOnly: true });
const cols = /** @type {{ name: string, type: string, system: number, listRule: string | null, viewRule: string | null, createRule: string | null, updateRule: string | null, deleteRule: string | null }[]} */ (
  /** @type {unknown} */ (db.prepare('SELECT name, type, system, listRule, viewRule, createRule, updateRule, deleteRule FROM _collections ORDER BY system, name').all()));
/** @param {string | null} r */
const ruleText = (r) => (r === null ? '-' : r === '' ? 'anyone'
  : r.replace(/@request\.auth\.collectionName\s*=\s*"editors"/g, 'editors')
    // PocketBase's own rule for its login bookkeeping: a logged-in account's own records
    .replace(/^@request\.auth\.id != '' && recordRef = @request\.auth\.id && collectionRef = @request\.auth\.collectionId$/, 'own'));
const ACTIONS = /** @type {const} */ (['list', 'view', 'create', 'update', 'delete']);
console.log(`Collections (rules from ${path.relative(root, dbFile) || dbFile}; "-" = superusers only, "anyone" = also visitors):`);
console.log(`  ${'name'.padEnd(16)}${ACTIONS.map((a) => a.padEnd(10)).join('')}`);
for (const c of cols) {
  const rules = ACTIONS.map((a) => c[/** @type {'listRule'} */ (`${a}Rule`)]);
  console.log(`  ${c.name.padEnd(16)}${rules.map((r) => ruleText(r).padEnd(10)).join('')}${c.system ? ' (PocketBase)' : ''}`);
}
console.log('  "own" = a logged-in account\'s own records (PocketBase\'s log-in bookkeeping)');
for (const c of cols) for (const a of ACTIONS) { const r = c[/** @type {'listRule'} */ (`${a}Rule`)]; if (r && ruleText(r).length > 9) console.log(`  ${c.name} ${a}: ${r}`); }
console.log('  open to visitors on purpose: trip view (the masked copy), photos view (one photo by id)');
for (const c of cols) {
  for (const a of ACTIONS) {
    const r = c[/** @type {'listRule'} */ (`${a}Rule`)];
    if (r === null) continue;
    const open = /** @type {Record<string, Record<string, string>>} */ (OPEN)[c.name]?.[a];
    if (r === '' && !open) fail(`${c.name}: ${a} is open to anyone, but it is not on the list of things opened on purpose`);
    else if (r !== '' && !/@request\.auth\./.test(r)) fail(`${c.name}: ${a} rule does not depend on the log-in: ${r}`);
  }
}

const apis = hookRoutes(root);
console.log('\nCustom APIs (pb_hooks):');
for (const a of apis) console.log(`  ${a.method} ${a.path.padEnd(18)} ${a.guard}${OPEN_API[a.path] ? ` — on purpose: ${OPEN_API[a.path]}` : ''}  (${a.file})`);
for (const a of apis) if (a.guard === 'anyone' && !OPEN_API[a.path]) fail(`${a.method} ${a.path} answers anyone, but it is not on the list of APIs opened on purpose`);

// Who PocketBase takes a request to come from (its rate limits and superuser IP list use it):
// only nginx's X-Real-IP (nginx/trip2077.conf $trip_client_ip), superusers from the home network
// only, and the log-in limit on. Read every time: a migration sets these once, the Dashboard can
// change them.
const settingsRow = /** @type {{ value?: unknown } | undefined} */ (db.prepare("SELECT value FROM _params WHERE id = 'settings'").get());
const settingsRaw = settingsRow?.value;
const settings = safeJson(typeof settingsRaw === 'string' ? settingsRaw : settingsRaw instanceof Uint8Array ? Buffer.from(settingsRaw).toString('utf8') : '');
if (!settings || typeof settings !== 'object') fail('PocketBase settings could not be read (encrypted?): the trusted proxy header and the superuser IP list are unchecked');
else {
  const tp = settings.trustedProxy || {};
  const sIPs = Array.isArray(settings.superuserIPs) ? settings.superuserIPs : [];
  const authRule = (settings.rateLimits?.rules || []).find((/** @type {{ label?: string }} */ r) => r.label === '*:auth');
  console.log(`\nWho a request comes from: trusted header ${JSON.stringify(tp.headers || [])}${tp.useLeftmostIP ? ' (leftmost)' : ''}; superuser IPs ${JSON.stringify(sIPs)}; log-in limit ${settings.rateLimits?.enabled && authRule ? `${authRule.maxRequests} per ${authRule.duration} s` : 'off'}`);
  if (JSON.stringify(tp.headers || []) !== '["X-Real-IP"]' || tp.useLeftmostIP) fail('PocketBase must trust X-Real-IP alone (set by nginx): anything else lets a visitor choose the address the log-in limit counts');
  if (!sIPs.length || sIPs.some((/** @type {string} */ c) => !/^192\.168\.\d{1,3}\.\d{1,3}(?:\/(?:1[6-9]|2\d|3[0-2]))?$/.test(c))) fail('PocketBase superuser IPs must be the home network (192.168.0.0/16) only');
  if (!settings.rateLimits?.enabled || !authRule) fail('PocketBase log-in rate limit (*:auth) is off');
}

// --- 2. ask as a visitor ---
/**
 * @param {string} p
 * @returns {Promise<{ status: number, text: string, json: any, challenge: boolean }>}
 */
async function get(p) {
  return ask(p);
}

/**
 * @param {string} p
 * @param {string} [body]  sent as JSON with POST (none: GET)
 * @returns {Promise<{ status: number, text: string, json: any, challenge: boolean }>}
 */
async function ask(p, body) {
  try {
    const init = body === undefined ? {} : { method: 'POST', body, headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/json' } };
    const res = await fetch(BASE + p, { headers: { 'User-Agent': UA, Accept: 'application/json' }, ...init, redirect: 'manual', signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, text, json, challenge: res.headers.get('cf-mitigated') === 'challenge' };
  } catch (err) {
    return { status: 0, text: String(err instanceof Error ? err.message : err), json: null, challenge: false };
  }
}

/** @type {{ where: string, text: string, json: any }[]} */
const answers = [];
/** @param {{ status: number }} r */
const st = (r) => String(r.status || 'no answer');
console.log(`\nAsked as a visitor (no log-in), ${BASE}:`);
for (const c of cols) {
  const list = await get(`/api/collections/${encodeURIComponent(c.name)}/records?perPage=500&skipTotal=1`);
  if (list.challenge) { fail(`${c.name}: Cloudflare's challenge answered, nothing was checked`); continue; }
  const items = list.status === 200 && Array.isArray(list.json?.items) ? list.json.items : [];
  /** @type {string[]} */
  let ids = [];
  try { ids = db.prepare(`SELECT id FROM "${c.name.replace(/"/g, '')}" ORDER BY id LIMIT 3`).all().map((r) => String(r.id)); } catch { /* views and the like */ }
  const views = [];
  for (const id of ids) views.push({ id, r: await get(`/api/collections/${encodeURIComponent(c.name)}/records/${encodeURIComponent(id)}`) });
  const open = /** @type {Record<string, Record<string, string>>} */ (OPEN)[c.name] || {};
  const shownViews = views.filter((v) => v.r.status === 200);
  let ok = true;
  if (items.length && !open.list) { ok = false; fail(`${c.name}: a visitor's list returns ${items.length} record(s)`); }
  if (list.status !== 200 && list.status !== 403 && list.status !== 401 && list.status !== 404) { ok = false; fail(`${c.name}: list answered ${st(list)}`); }
  if (shownViews.length && !open.view) { ok = false; fail(`${c.name}: a visitor can view record(s) ${shownViews.map((v) => v.id).join(', ')}`); }
  if (items.length) answers.push({ where: `${c.name} list`, text: list.text, json: list.json });
  for (const v of shownViews) answers.push({ where: `${c.name} ${v.id}`, text: v.r.text, json: v.r.json });
  const viewText = views.length ? views.map((v) => st(v.r)).join('/') : 'no records to try';
  if (ok) console.log(`  OK    ${c.name.padEnd(16)} list ${st(list)}${list.status === 200 ? ` (${items.length} record${items.length === 1 ? '' : 's'})` : ''}, view ${viewText}${open.list || open.view ? '  — open on purpose' : ''}`);
}
// POST routes that only read (the route planner with a found place or the phone's position,
// the place search): asked too, with an empty JSON body; a visitor must get nothing
const READ_POST = new Set(['POST /api/trip/route', 'POST /api/trip/search']);
for (const a of apis) {
  const readPost = READ_POST.has(`${a.method} ${a.path}`);
  if (a.method !== 'GET' && !readPost) { console.log(`  --    ${a.method} ${a.path}: not asked (changes data)`); continue; }
  const r = readPost ? await ask(a.path, '{}') : await get(a.path);
  if (r.challenge) { fail(`${a.path}: Cloudflare's challenge answered, nothing was checked`); continue; }
  if (r.status === 200) {
    if (!OPEN_API[a.path]) { fail(`${a.path}: answers a visitor (200)`); continue; }
    answers.push({ where: a.path, text: r.text, json: r.json });
    console.log(`  OK    ${a.path.padEnd(16)} ${st(r)}${Array.isArray(r.json?.items) ? ` (${r.json.items.length} items)` : ''}  — open on purpose`);
  } else if (r.status === 401 || r.status === 403) {
    console.log(`  OK    ${a.path.padEnd(16)} ${st(r)}`);
  } else if (r.status === 404 && r.json?.message === 'File not found.') {
    // home network only: from outside nginx makes it read like a route that is not there
    console.log(`  OK    ${a.path.padEnd(16)} 404, like no such route (home network only)`);
  } else {
    fail(`${a.path}: answered ${st(r)}`);
  }
}
const own = ['/api/collections', '/api/settings', '/api/logs', '/api/backups', '/api/crons', '/api/health'];
const ownRes = [];
for (const p of own) {
  const r = await get(p);
  ownRes.push(`${p} ${st(r)}`);
  if (r.status === 200 && !PB_OPEN[p]) fail(`${p}: answers a visitor (200)`);
  if (r.status === 200 && PB_OPEN[p]) answers.push({ where: p, text: r.text, json: r.json });
}
console.log(`  PocketBase's own: ${ownRes.join(', ')}`);

// --- home-network-only paths, every spelling, as nginx answers from here (a container looks like the tunnel) ---
console.log('\nnginx, as seen from here (tools/nginx-checks.mjs):');
// sample values for the routes' parameters: every collection by name and id, a record of each, a
// stored photo (the trip's own record id, the newest revision)
/** @type {import('./nginx-checks.mjs').Samples} */
const samples = { collections: [], ids: { trip: 'trip2077dataset' }, files: {} };
for (const c of /** @type {{ id: string, name: string, system: number }[]} */ (/** @type {unknown} */ (db.prepare('SELECT id, name, system FROM _collections ORDER BY system, name').all()))) {
  samples.collections.push(c.name);
  if (!c.system) samples.collections.push(c.id);
  try {
    const row = /** @type {{ id?: string } | undefined} */ (db.prepare(`SELECT id FROM "${c.name.replace(/"/g, '')}" ORDER BY ${c.name === 'trip_revisions' ? 'created DESC' : 'id'} LIMIT 1`).get());
    if (row?.id && !samples.ids[c.name]) samples.ids[c.name] = String(row.id);
  } catch { /* views and the like */ }
}
try {
  const ph = /** @type {{ id: string, file: string } | undefined} */ (db.prepare("SELECT id, file FROM photos WHERE file != '' ORDER BY id LIMIT 1").get());
  if (ph) samples.files.photos = [String(ph.id), String(ph.file)];
} catch { /* no photos collection */ }
const probes = await nginxChecks(BASE, { fail, log: (s) => console.log(`  ${s}`) }, { samples });
// PocketBase's request log next to data.db: which of those requests got there
judgeLog(await reachedPocketBase(path.join(path.dirname(dbFile), 'auxiliary.db'), probes), probes, { fail, log: (s) => console.log(`  ${s}`) });

// --- 3. contents ---
console.log(`\nContents of the ${answers.length} answers:`);
let found = 0;
for (const a of answers) {
  for (const w of findPrivate(a.text, look)) { found += 1; fail(`${a.where}: contains private text: ${hint(w)}`); }
}
if (!found) console.log(`  OK    none of the ${look.names.length} private words and values (hotel names, addresses, phones, flight numbers, airlines, booking, room and flight details) and ${look.times.length} times only the full trip has`);

// the site's own files, fetched as a visitor (served to everyone, so the same words must not be
// in them either: a code comment or an example counts)
const siteFiles = siteTextFiles(root);
let siteRead = 0;
let siteBad = 0;
for (const f of siteFiles) {
  const r = await get(`/${f}`);
  if (r.status !== 200) continue;
  siteRead += 1;
  for (const w of findPrivate(r.text, look)) { siteBad += 1; fail(`/${f}: contains private text: ${hint(w)}`); }
}
if (!siteBad) console.log(`  OK    site files: ${siteRead} of ${siteFiles.length} read as a visitor, none with private text`);

// uploaded photos: each one a visitor can open, checked for a GPS position (photos.pb.js refuses
// them on upload; this finds any that came in before that, or around it)
/** @type {{ id: string, file: string }[]} */
let photos = [];
try { photos = /** @type {{ id: string, file: string }[]} */ (/** @type {unknown} */ (db.prepare('SELECT id, file FROM photos ORDER BY id').all())); } catch { /* no photos collection */ }
let photoBad = 0;
for (const ph of photos) {
  try {
    const res = await fetch(`${BASE}/api/files/photos/${encodeURIComponent(ph.id)}/${encodeURIComponent(ph.file)}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    // a photo visitors cannot open is broken on the page too (a file name nginx's list of what the
    // site sends does not take, say)
    const why = res.ok ? gpsIn(new Uint8Array(await res.arrayBuffer())) : `a visitor gets HTTP ${res.status}`;
    if (why) { photoBad += 1; fail(`photo ${ph.id}: ${why}`); }
  } catch (err) {
    fail(`photo ${ph.id}: could not be read (${err instanceof Error ? err.message : err})`);
  }
}
if (!photoBad) console.log(`  OK    uploaded photos: ${photos.length ? `${photos.length} checked, none with a GPS position` : 'none uploaded'}`);

// --- 4. positions ---
/**
 * Every [lng, lat] pair in Thailand, with where it is.
 * @param {any} v
 * @param {string[]} at
 * @param {{ at: string[], ll: [number, number] }[]} out
 */
function points(v, at, out) {
  if (Array.isArray(v)) {
    if (v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number' && v[0] > 97 && v[0] < 106 && v[1] > 5 && v[1] < 21) out.push({ at, ll: [v[0], v[1]] });
    else v.forEach((x, i) => points(x, [...at, String(i)], out));
  } else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) points(k === 'data' && typeof x === 'string' ? safeJson(x) : x, [...at, k], out);
  }
  return out;
}
/** @param {string} s */
function safeJson(s) { try { return JSON.parse(s); } catch { return s; } }

let routes = 0;
let closestEnd = Infinity;
let closestAny = Infinity;
for (const a of answers) {
  if (!a.json) continue;
  /** @type {{ key: string, parts: { c?: [number, number][] }[] }[]} */
  const found = [];
  if (a.where === '/api/trip/legs') for (const it of a.json.items || []) found.push({ key: String(it.key), parts: it.parts || [] });
  if (a.where.startsWith('routes')) for (const it of a.json.items || [a.json]) found.push({ key: String(it.id || it.key), parts: safeJson(it.data)?.parts || it.data?.parts || [] });
  for (const r of found) {
    const pts = r.parts.flatMap((p) => p.c || []);
    if (!pts.length) continue;
    routes += 1;
    for (const [end, ll] of [['start', pts[0]], ['end', pts[pts.length - 1]]]) {
      const n = nearest(/** @type {number[]} */ (ll));
      closestEnd = Math.min(closestEnd, n.m);
      if (n.m < NEAR_M) fail(`route ${r.key} (${a.where}): its ${end} is ${n.m} m from the ${n.label}`);
    }
    for (const ll of pts) closestAny = Math.min(closestAny, nearest(ll).m);
  }
  // everything else: markers (places) and any other position
  for (const p of points(a.json, [], [])) {
    if (p.at.includes('parts')) continue; // route geometry, checked above
    const n = nearest(p.ll);
    const placeAt = p.at.indexOf('places');
    const place = placeAt >= 0 ? p.at[placeAt + 1] : null;
    if (n.m < AT_M) fail(`${a.where} ${p.at.slice(-3).join('.')}: a position ${n.m} m from the ${n.label}`);
    else if (place && n.m < NEAR_M && !decide.some((d) => d.startsWith(`marker ${place}:`))) decide.push(`marker ${place}: ${n.m} m from the ${n.label}`);
  }
}
console.log(`  routes: ${routes} checked; ${failures.some((f) => f.startsWith('route ')) ? 'some start or end too close (above)' : `none starts or ends within ${NEAR_M} m of a hotel`}${routes ? ` (closest end ${closestEnd} m; closest point anywhere along a route ${closestAny} m)` : ''}`);
if (decide.length) for (const d of decide) console.log(`  DECIDE ${d}`);
else console.log(`  map markers within ${NEAR_M} m of a hotel: none`);

console.log(`\n${failures.length ? `FAILED: ${failures.length} problem(s)` : 'OK: nothing private reaches a visitor'}${decide.length ? `; ${decide.length} marker(s) for you to decide` : ''}`);
process.exit(failures.length ? 1 : 0);
