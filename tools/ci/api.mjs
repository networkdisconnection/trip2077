// The API of the running stack, asked the way a visitor from outside, an editor on the home network
// and the operator do (tools/ci/run.sh stack). Runs in a container on both networks: nginx sees
// 10.207.78.x (outside) or 192.168.247.x (home), whichever address is asked. Works with any trip in
// seed/trip.json: what must stay hidden is read from it.
// stdin: { superuser, editor }, both { email, password }: accounts of this run only, never printed.
// Usage: node tools/ci/api.mjs            the superuser makes the editor's account, then everything
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = 'http://10.207.78.10:8080';
const HOME = 'http://192.168.247.10:8080';
const TRIP = '/api/collections/trip/records/trip2077dataset';
const root = fileURLToPath(new URL('../..', import.meta.url));
const seed = JSON.parse(fs.readFileSync(`${root}/seed/trip.json`, 'utf8'));
const accounts = JSON.parse(fs.readFileSync(0, 'utf8'));
let bad = 0;

/** @typedef {{ status: number, text: string, json: any, ms: number, headers: Headers }} Answer */
/** @param {string} label @param {boolean} pass @param {string | number} [info] */
function ok(label, pass, info = '') {
  if (!pass) bad += 1;
  console.log(`${pass ? 'OK  ' : 'FAIL'} ${label}${info === '' ? '' : `: ${info}`}`);
}
/**
 * @param {string} base @param {string} method @param {string} path @param {{ body?: unknown, token?: string }} [more]
 * @returns {Promise<Answer>}
 */
async function ask(base, method, path, { body, token } = {}) {
  /** @type {Record<string, string>} */
  const headers = { Accept: 'application/json' };
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = token;
  const t = Date.now();
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, text, json, ms: Date.now() - t, headers: r.headers };
}
const pause = (/** @type {number} */ ms) => new Promise((r) => { setTimeout(r, ms); });

// what no visitor may read: the hotels' names, addresses and phones, the flights' numbers and airlines
/** @type {string[]} */
const hidden = [];
for (const id of seed.stays) { const p = seed.places[id]; hidden.push(p.name, p.zh, p.addr, p.phone, ...(seed.stayInfo[id]?.tips ?? [])); }
for (const f of seed.flights) hidden.push(f.code, f.airline);
const secrets = hidden.filter((s) => typeof s === 'string' && s.length >= 4).map((s) => s.toLowerCase());
const shown = (/** @type {string} */ text) => secrets.filter((s) => text.toLowerCase().includes(s)).length;
// two places a route can lead between, and one to edit: not hotels, in Thailand
/** @type {[string, any][]} */
const places = Object.entries(seed.places).filter(([id, p]) => !seed.stays.includes(id) && p.ll && p.ll[0] > 98 && p.ll[0] < 105 && p.ll[1] < 20);
const [[A], [B]] = places;

// --- accounts ---
const su = (await ask(HOME, 'POST', '/api/collections/_superusers/auth-with-password', { body: { identity: accounts.superuser.email, password: accounts.superuser.password } })).json?.token;
ok('superuser logs in from the home network', !!su);
const made = await ask(HOME, 'POST', '/api/collections/editors/records', { token: su, body: { ...accounts.editor, passwordConfirm: accounts.editor.password } });
ok('superuser makes an editor account', made.status === 200, made.status);
const login = { identity: accounts.editor.email, password: accounts.editor.password };
const auth = await ask(HOME, 'POST', '/api/collections/editors/auth-with-password', { body: login });
const token = auth.json?.token;
ok('editor logs in from the home network, no Turnstile', !!token, auth.status);
const noToken = await ask(OUT, 'POST', '/api/collections/editors/auth-with-password', { body: login });
ok('from outside without a Turnstile token: refused', noToken.status === 403, `${noToken.status} ${noToken.json?.message}`);
const unproven = await ask(OUT, 'POST', '/api/collections/editors/auth-with-password', { body: { ...login, 'cf-turnstile-response': 'XXXX.DUMMY.TOKEN.XXXX' } });
ok('from outside, Cloudflare cannot be asked: refused', unproven.status === 403, `${unproven.status} ${unproven.json?.message}`);

// --- routes of the legs: computed now instead of at the next 5 minutes ---
const run = await ask(HOME, 'POST', '/api/crons/trip2077-routes', { token: su });
ok('the route job can be started', run.status === 204, run.status);
let before = -1;
for (let i = 0; i < 60; i += 1) {
  const s = await ask('http://stub:8098', 'GET', '/stats');
  if (s.json?.routes === before && before > 0) break;
  before = s.json?.routes ?? 0;
  await pause(3000);
}
const legs = await ask(OUT, 'GET', '/api/trip/legs');
const all = await ask(HOME, 'GET', '/api/trip/legs', { token });
const count = (/** @type {Answer} */ r) => r.json?.items?.length ?? 0;
ok('editors get routes, visitors fewer (none at a hotel)', legs.status === 200 && count(all) > count(legs) && count(legs) > 0, `${count(all)} and ${count(legs)}`);
const stats = (await ask('http://stub:8098', 'GET', '/stats')).json;
ok('route service: at most one request per second', stats.routes > 1 && stats.minGapMs >= 1000, `${stats.routes} requests, ${stats.minGapMs} ms apart at least`);
ok('route service: the site says who it is', stats.agents.length === 1 && /^trip2077\/\d/.test(stats.agents[0]), stats.agents.join(', '));

// --- a visitor ---
const page = await ask(OUT, 'GET', '/');
ok('the page', page.status === 200 && /default-src 'none'/.test(page.headers.get('content-security-policy') || ''), `${page.status}, with a content security policy`);
ok('no hotel and no flight in the page', shown(page.text) === 0);
const v = await ask(OUT, 'GET', TRIP);
ok('the trip is the public copy', v.status === 200 && v.json?.data?.public === true && v.text.includes('█'));
ok('no hotel and no flight in it', shown(v.text) === 0, `${secrets.length} texts looked for`);
const list = await ask(OUT, 'GET', '/api/collections/trip/records');
const homeList = await ask(HOME, 'GET', `/api/collections/trip/records?filter=${encodeURIComponent('data ~ "a"')}`);
ok('a list of trips cannot be asked or searched', list.status === 404 && homeList.json?.items?.length === 0, `${list.status}, ${homeList.json?.items?.length} on the home network`);
for (const [m, p, want] of /** @type {[string, string, number[]][]} */ ([
  ['GET', '/_/', [404]], ['GET', '/api/settings', [404]], ['GET', '/api/collections', [404]], ['GET', '/api/collections/editors/records', [404]],
  ['GET', '/api/collections/trip_revisions/records', [200, 403, 404]], ['GET', '/api/trip/gps', [401]], ['GET', `/api/trip/route?from=${A}&to=${B}&mode=WALK`, [401]],
  ['POST', '/api/trip/search', [401]], ['PATCH', TRIP, [403, 404]], ['DELETE', TRIP, [404]],
])) {
  const r = await ask(OUT, m, p, m === 'POST' || m === 'PATCH' ? { body: {} } : {});
  ok(`${m} ${p.split('?')[0]} gives a visitor nothing`, want.includes(r.status) && !(r.json?.items?.length > 0) && shown(r.text) === 0, r.status);
}
ok('the Dashboard is there on the home network', (await ask(HOME, 'GET', '/_/')).status === 200);

// --- an editor: position, search, planner ---
const gps = await ask(OUT, 'GET', '/api/trip/gps', { token });
ok('GPS position', gps.json?.fix === true && gps.json?.stale === false, `${gps.json?.track?.length} points of the track`);
const found = await ask(OUT, 'POST', '/api/trip/search', { token, body: { q: 'Victory Monument', lang: 'zh' } });
ok('place search', found.json?.ok === true && found.json.items.length === 1 && !/10110/.test(found.json.items[0].sub), found.json?.items?.[0]?.sub);
ok('place search, one letter', (await ask(OUT, 'POST', '/api/trip/search', { token, body: { q: 'x' } })).status === 400);
const plan = (/** @type {string} */ from, /** @type {string} */ to, /** @type {string} */ mode) => ask(OUT, 'POST', '/api/trip/route', { token, body: { from, to, mode } });
const line = (/** @type {Answer} */ r) => (r.json?.ok ? r.json.parts.map((/** @type {any} */ p) => (p.k === 'x' ? `[${p.st}]` : p.line || p.k)).join(' ') : r.json?.reason || r.json?.message || r.status);
const walk = await plan('@100.53470,13.74620', A, 'WALK');
ok('planner: a walk to a place of the trip', walk.json?.ok === true, line(walk));
const bts = await plan('@100.51090,13.72650', '@100.53470,13.74610', 'BTS');
ok('planner: ICONSIAM to Siam by BTS, one change', /gold \[s7\] silom/.test(line(bts)), line(bts));
const mrt = await plan('@100.54630,13.91350', '@100.56040,13.73710', 'MRT');
ok('planner: IMPACT to Asok by MRT, three changes', /impact \[pk10\] pink \[pp11\] purple \[bl10\] blue/.test(line(mrt)), line(mrt));
const tokyo = await plan('@139.69170,35.68950', A, 'WALK');
ok('planner: nothing outside Thailand', tokyo.json?.ok === false && /不在泰國/.test(tokyo.json.reason), line(tokyo));
ok('planner: a way of travel that does not exist', (await plan(A, B, 'PLANE')).status === 400);

// --- saving ---
const rec = await ask(OUT, 'GET', TRIP, { token });
ok('the editor gets the whole trip', rec.json?.data?.public !== true && shown(rec.text) === secrets.length, `${shown(rec.text)} of ${secrets.length}`);
const revisions = async () => (await ask(OUT, 'GET', '/api/collections/trip_revisions/records?perPage=1&fields=id', { token })).json?.totalItems;
const save = (/** @type {any} */ data, /** @type {string} */ base) => ask(OUT, 'PATCH', TRIP, { token, body: { data: JSON.stringify(data), base, note: 'CI' } });
const changed = (/** @type {(d: any) => void} */ f) => { const d = structuredClone(rec.json.data); f(d); return d; };
const had = await revisions();
const saved = await save(changed((d) => { d.places[A].cost = 'CI ฿'; }), rec.json.updated);
ok('save', saved.status === 200, saved.status === 200 ? '' : saved.text.slice(0, 200));
ok('the old version is kept', (await revisions()) === had + 1, `${had} and one more`);
const stale = await save(rec.json.data, rec.json.updated);
ok('save from an old copy: refused, nothing overwritten', stale.status === 409, stale.json?.message);
ok('a visitor sees the change', (await ask(OUT, 'GET', TRIP)).json?.data?.places?.[A]?.cost === 'CI ฿');
/** @param {string} label @param {(d: any) => void} f */
const refused = async (label, f) => { const r = await save(changed(f), saved.json?.updated); ok(label, r.status === 400, `${r.status} ${String(r.json?.message).replace(/\s+/g, ' ').slice(0, 110)}`); };
await refused('save without a name: refused', (d) => { d.places[A].name = ''; });
await refused('save with a phone number nobody checked: refused', (d) => { d.places[A].phone = '+66 81 555 0123'; });
await refused('save with a place that does not exist: refused', (d) => { d.days[0].items[0].p = 'nowhere'; });

// --- photos: a 1x1 JPEG, and the same with an EXIF GPS latitude reference ---
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
const tiff = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0, 0, 1, 0, 1, 0, 2, 0, 0, 0, 2, 0x4e, 0, 0, 0, 0, 0, 0, 0]);
const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
const GPS_JPEG = Buffer.concat([JPEG.subarray(0, 2), Buffer.from([0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255]), exif, JPEG.subarray(2)]);
/** @param {Buffer} bytes @param {string} [as] */
const upload = (bytes, as) => { const fd = new FormData(); fd.append('file', new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), 'ci.jpg'); return ask(OUT, 'POST', '/api/collections/photos/records', { body: fd, token: as }); };
const up = await upload(JPEG, token);
const file = await ask(OUT, 'GET', `/api/files/photos/${up.json?.id}/${up.json?.file}`);
ok('an editor uploads a photo, a visitor sees it', up.status === 200 && file.status === 200 && file.headers.get('content-type') === 'image/jpeg', `${up.status}, ${file.status}`);
const gpsPhoto = await upload(GPS_JPEG, token);
ok('a photo that says where it was taken: refused', gpsPhoto.status === 400, gpsPhoto.json?.message);
ok('a visitor cannot upload', [400, 401, 403].includes((await upload(JPEG)).status));

console.log(bad ? `${bad} check(s) FAILED` : 'all API checks OK');
process.exit(bad ? 1 : 0);
