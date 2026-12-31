/// <reference path="../../types/pocketbase-0.43.3.d.ts" />
// Routes for the trip's legs (README 路線), computed ahead and stored in `routes`:
//   foot / car  FOSSGIS OSRM (routing.openstreetmap.de): at most one request per second,
//               User-Agent trip2077/<version>; that service logs requests, so the trip's legs
//               send only the trip's own places and stations
//   rail        the rail graph (lib/rail-graph.js), plus walks (OSRM foot) to and from the
//               stations; the ride time comes from the trip's timing on the page
// routes.pb.js runs run() every 5 minutes for legs without a route (or marked stale by
// trip-routes rebuild), plan() for the editors' planner between two places of the trip, and
// planAt() for the planner with another end: a place found by search or where the phone is
// (since 2026-12-10, the owner's choice: that position does go to FOSSGIS, from this server,
// only when the editor asks for the route, and is never stored). When FOSSGIS cannot be reached,
// the leg is tried again later (5 minutes, doubling up to 6 hours); the page keeps its arc.
// The collection is for editors only: the page gets the routes of the trip's current legs from
// legRoutes() (/api/trip/legs), visitors only those public.js publicLegKeys allows. Routes no
// current leg uses (old legs, the planner's results) are deleted a day after their last use.

const VERSION = '3.0';
const UA = `trip2077/${VERSION}`;
// another OSRM server with the same paths (/routed-foot, /routed-car) can stand in: ROUTES_URL in .env
const OSRM = ($os.getenv('ROUTES_URL') || 'https://routing.openstreetmap.de').replace(/\/+$/, '');
const TRIP_ID = 'trip2077dataset';
const GAP_MS = 1100; // FOSSGIS: at most 1 request per second
const WAIT_MAX_MS = 10000; // the planner: a longer queue than this is refused at once instead of waiting
const PER_RUN = 150; // requests in one run at most (every leg from scratch needs about 70)
const UNUSED_MS = 86400000; // a route no current leg uses is deleted this long after its last use
const SIMPLIFY_M = 4; // geometry tolerance, metres
const WALK_MIN_M = 40; // closer than this to the station: no walk part
const BUSY = '路線服務正在忙，請稍後再試'; // the planner's answer when the queue is too long
const ID = /^[a-z][a-z0-9]*$/;
// a point as the planner sends it (POST /api/trip/route): "@<longitude>,<latitude>"
const POINT = /^@(-?\d{1,3}(?:\.\d{1,9})?),(-?\d{1,2}(?:\.\d{1,9})?)$/;
// Thailand, with a margin (the trip's places are checked against the same country, npm run data):
// nothing elsewhere is routed
const BOX = { w: 97.3, e: 105.7, s: 5.5, n: 20.5 };

/**
 * site/js/legs.js (with stations.js and geo.js's distM), as bundled into lib/legs.js by
 * tools/build-validator.mjs. The types mirror site/js/types.js.
 * @typedef {[number, number]} LngLat
 * @typedef {{ station: number, transfer: number }} Timing
 * @typedef {{ ll: LngLat, name: string, place?: string, st?: string }} LegPoint
 * @typedef {{ day: number, idx: number, m: string, profile: 'foot'|'car'|'rail'|null, approx: boolean, a: LegPoint|null, b: LegPoint|null, aBy: string|null, bBy: string|null, fromSt?: string, toSt?: string, spec: string|null, key: string|null }} Leg
 * @typedef {{ name: string, short?: string, sys: string, lines: string[], ll: LngLat }} Station
 * @typedef {{ k: 'walk'|'car', m: number, s: number, c: LngLat[], straight?: true } | { k: 'rail', line: string, n: number, m: number, c: LngLat[] } | { k: 'x', st: string }} RoutePart
 * @typedef {{ places: Record<string, unknown>, days: { n: number, items: Record<string, unknown>[] }[], map: { rail?: Timing } }} Trip
 * @typedef {object} LegsLib
 * @property {(trip: Trip) => Leg[]} tripLegs
 * @property {(places: Record<string, unknown>, from: string, to: string, m: string) => Leg | string} planLeg
 * @property {(a: LegPoint, b: LegPoint, m: string) => Leg | string} planLegAt
 * @property {(places: Record<string, unknown>, id: string) => LegPoint | null} placePoint
 * @property {(parts: RoutePart[], timing: Timing) => { m: number, s: number, walk: number, n: number, x: number }} routeTotals
 * @property {(ll: LngLat, m: string) => string | null} gmapsDir
 * @property {(a: LngLat, b: LngLat) => number} distM
 * @property {Record<string, Station>} STATIONS
 * @property {Record<string, { profile: string | null, approx: boolean, travel: string | null }>} ROUTING
 * @property {Timing} RAIL_DEFAULT
 */
/**
 * What computing a leg gave. requests: OSRM requests it took. busy: the queue was too long for
 * someone waiting for the answer (nothing to store).
 * @typedef {{ status: 'ok'|'none'|'error'|'busy', parts: RoutePart[], dist: number, secs: number, err: string, requests: number }} Outcome
 */

/** @returns {LegsLib} */
const legsLib = () => /** @type {LegsLib} */ (require(`${__hooks}/lib/legs.js`));
/** @returns {typeof import('./rail.js')} */
const railLib = () => /** @type {typeof import('./rail.js')} */ (require(`${__hooks}/lib/rail.js`));
/** @returns {import('./rail.js').Graph} */
const graph = () => /** @type {import('./rail.js').Graph} */ (require(`${__hooks}/lib/rail-graph.js`));

/** @returns {Trip} */
function loadTrip() {
  return JSON.parse($app.findRecordById('trip', TRIP_ID).getString('data'));
}

/**
 * @param {Trip} trip
 * @returns {Timing}
 */
const timingOf = (trip) => trip.map.rail || legsLib().RAIL_DEFAULT;

/** PocketBase's date format, for date fields. @param {number} ms */
const pbDate = (ms) => new Date(ms).toISOString().replace('T', ' ');

/** @param {string} s  a date field's value ('' when empty) */
const msOf = (s) => (s ? Date.parse(s.replace(' ', 'T')) : 0);

/**
 * @param {string} key
 * @returns {core.Record | null}
 */
function findByKey(key) {
  try { return $app.findFirstRecordByData('routes', 'key', key); } catch { return null; }
}

/**
 * Only one run at a time (a run can take a few minutes; PocketBase starts the next one on
 * schedule regardless). True: this run may go ahead.
 */
function claim() {
  let mine = false;
  $app.store().setFunc('trip2077.routes.busy', (old) => {
    const now = Date.now();
    if (typeof old === 'number' && now - old < 15 * 60000) return old;
    mine = true;
    return now;
  });
  return mine;
}

const release = () => $app.store().remove('trip2077.routes.busy');

/**
 * Wait for this process's next free request slot (shared by the cron run and the planner). False,
 * without waiting, when the queue is already longer than max (no slot taken then).
 * @param {number} max  milliseconds
 */
function waitSlot(max) {
  let slot = 0;
  let ok = true;
  $app.store().setFunc('trip2077.osrm.next', (old) => {
    const now = Date.now();
    slot = typeof old === 'number' && old > now ? old : now;
    if (slot - now > max) { ok = false; return old; }
    return slot + GAP_MS;
  });
  if (!ok) return false;
  const d = slot - Date.now();
  if (d > 0) sleep(d);
  return true;
}

/**
 * Douglas–Peucker in metres, then 5 decimals (about 1 m).
 * @param {LngLat[]} pts
 * @returns {LngLat[]}
 */
function simplify(pts) {
  const kx = 111320 * Math.cos(((pts[0]?.[1] || 13.75) * Math.PI) / 180);
  const ky = 110574;
  const P = pts.map((p) => [p[0] * kx, p[1] * ky]);
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  /** @type {[number, number][]} */
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = /** @type {[number, number]} */ (stack.pop());
    const len = Math.hypot(P[b][0] - P[a][0], P[b][1] - P[a][1]) || 1;
    let far = -1;
    let at = -1;
    for (let i = a + 1; i < b; i += 1) {
      const d = Math.abs((P[b][0] - P[a][0]) * (P[a][1] - P[i][1]) - (P[a][0] - P[i][0]) * (P[b][1] - P[a][1])) / len;
      if (d > far) { far = d; at = i; }
    }
    if (far > SIMPLIFY_M) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  /** @type {LngLat[]} */
  const out = [];
  pts.forEach((p, i) => { if (keep[i]) out.push([Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5]); });
  return out;
}

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * One OSRM route. null: OSRM found none (NoRoute / NoSegment); throws when the service fails,
 * and BUSY when the queue for it is longer than max.
 * @param {'foot'|'car'} profile
 * @param {LngLat} a
 * @param {LngLat} b
 * @param {number} max  milliseconds
 * @returns {{ m: number, s: number, c: LngLat[] } | null}
 */
function osrm(profile, a, b, max) {
  if (!waitSlot(max)) throw new Error(BUSY);
  const url = `${OSRM}/routed-${profile}/route/v1/driving/${a[0]},${a[1]};${b[0]},${b[1]}?overview=full&geometries=geojson&steps=false&alternatives=false`;
  const res = $http.send({ url, method: 'GET', headers: { 'User-Agent': UA, Accept: 'application/json' }, timeout: 15 });
  /** @type {unknown} */
  const j = res.json;
  const code = isObj(j) && typeof j.code === 'string' ? j.code : '';
  if (code === 'NoRoute' || code === 'NoSegment') return null;
  if (res.statusCode !== 200 || code !== 'Ok') throw new Error(`OSRM ${profile}: HTTP ${res.statusCode}${code ? ` ${code}` : ''}`);
  const r = isObj(j) && Array.isArray(j.routes) ? j.routes[0] : null;
  const g = isObj(r) && isObj(r.geometry) ? r.geometry : null;
  const raw = g && Array.isArray(g.coordinates) ? g.coordinates : [];
  /** @type {LngLat[]} */
  const c = [];
  for (const p of raw) if (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number') c.push([p[0], p[1]]);
  if (!isObj(r) || typeof r.distance !== 'number' || typeof r.duration !== 'number' || c.length < 2) throw new Error(`OSRM ${profile}: no route in the answer`);
  const L = legsLib();
  const pts = simplify(c);
  // OSRM starts and ends on the nearest road: join it to the places themselves
  if (L.distM(a, pts[0]) > 10) pts.unshift(a);
  if (L.distM(b, pts[pts.length - 1]) > 10) pts.push(b);
  return { m: Math.round(r.distance), s: Math.round(r.duration), c: pts };
}

/**
 * The route of one leg.
 * @param {Leg} leg
 * @param {Timing} timing  only chooses between rail paths; the page applies the times
 * @param {number} [max]  longest queue to wait in, in milliseconds (the cron run: any)
 * @returns {Outcome}
 */
function compute(leg, timing, max = Infinity) {
  const L = legsLib();
  let requests = 0;
  /**
   * @param {'foot'|'car'} profile
   * @param {LngLat} a
   * @param {LngLat} b
   */
  const ask = (profile, a, b) => { requests += 1; return osrm(profile, a, b, max); };
  /**
   * A walk to or from a station; a straight line when OSRM has no path.
   * @param {LngLat} a
   * @param {LngLat} b
   * @returns {RoutePart}
   */
  const walk = (a, b) => {
    const r = ask('foot', a, b);
    if (r) return { k: 'walk', ...r };
    const m = Math.round(L.distM(a, b));
    return { k: 'walk', m, s: Math.round(m / 1.25), c: [a, b], straight: true };
  };
  /**
   * @param {RoutePart[]} parts
   * @returns {Outcome}
   */
  const ok = (parts) => {
    let dist = 0;
    let secs = 0;
    for (const p of parts) if (p.k !== 'x') { dist += p.m; if (p.k !== 'rail') secs += p.s; }
    return { status: 'ok', parts, dist, secs, err: '', requests };
  };
  try {
    if (leg.profile === 'foot' || leg.profile === 'car') {
      if (!leg.a || !leg.b) throw new Error('no end points');
      const r = ask(leg.profile, leg.a.ll, leg.b.ll);
      if (!r) return { status: 'none', parts: [], dist: 0, secs: 0, err: 'OSRM found no route', requests };
      return ok([{ k: leg.profile === 'foot' ? 'walk' : 'car', ...r }]);
    }
    const s1 = leg.fromSt ? L.STATIONS[leg.fromSt] : undefined;
    const s2 = leg.toSt ? L.STATIONS[leg.toSt] : undefined;
    if (leg.profile !== 'rail' || !leg.fromSt || !leg.toSt || !s1 || !s2) throw new Error('nothing to route');
    const rides = railLib().ride(graph(), leg.fromSt, leg.toSt, s1.sys, timing);
    if (!rides) return { status: 'none', parts: [], dist: 0, secs: 0, err: 'the stations are not connected', requests };
    /** @type {RoutePart[]} */
    const parts = [];
    if (leg.a && L.distM(leg.a.ll, s1.ll) > WALK_MIN_M) parts.push(walk(leg.a.ll, s1.ll));
    for (const p of rides) parts.push(p);
    if (leg.b && L.distM(s2.ll, leg.b.ll) > WALK_MIN_M) parts.push(walk(s2.ll, leg.b.ll));
    return ok(parts);
  } catch (err) {
    if (err instanceof Error && err.message === BUSY) return { status: 'busy', parts: [], dist: 0, secs: 0, err: BUSY, requests };
    // Go's error text repeats the request URL: keep only what went wrong
    const msg = (err instanceof Error ? err.message : String(err)).replace(/"?https?:\/\/[^\s"]*"?:?\s*/g, '');
    return { status: 'error', parts: [], dist: 0, secs: 0, err: msg.slice(0, 300), requests };
  }
}

/**
 * Should this stored route be computed (again) now?
 * @param {core.Record} rec
 * @param {number} now
 */
function due(rec, now) {
  if (rec.getBool('stale')) return msOf(rec.getString('next')) <= now;
  if (rec.getString('status') === 'ok') return false;
  return msOf(rec.getString('next')) <= now;
}

/**
 * Save an outcome. A route that was fine and only failed to refresh (stale, FOSSGIS down)
 * keeps its old parts until the next try works.
 * @param {core.Record | null} rec
 * @param {Leg} leg
 * @param {Outcome} out
 * @param {number} now
 */
function save(rec, leg, out, now) {
  const r = rec || new Record($app.findCollectionByNameOrId('routes'));
  const keepOld = !!rec && out.status === 'error' && rec.getString('status') === 'ok';
  const tries = out.status === 'ok' ? 0 : (rec ? rec.getInt('tries') : 0) + 1;
  r.set('key', leg.key || '');
  r.set('profile', leg.profile || '');
  r.set('spec', leg.spec || '');
  if (!keepOld) {
    r.set('status', out.status);
    r.set('data', { parts: out.parts });
    r.set('dist', out.dist);
    r.set('secs', out.secs);
  }
  r.set('tries', tries);
  const wait = out.status === 'ok' ? 0 : out.status === 'none' ? 7 * 86400000 : Math.min(6 * 3600000, 5 * 60000 * 2 ** Math.min(tries - 1, 10));
  r.set('next', wait ? pbDate(now + wait) : '');
  r.set('err', out.err);
  r.set('stale', keepOld);
  r.set('used', pbDate(now));
  try {
    $app.save(r);
  } catch (err) {
    // the cron run and the planner can finish the same new leg at once: the first one wins
    if (rec || !findByKey(leg.key || '')) throw err;
  }
}

/**
 * Note that a stored route is still needed (once a day is enough for pruning).
 * @param {core.Record} rec
 * @param {number} now
 */
function touch(rec, now) {
  if (now - msOf(rec.getString('used')) < 86400000) return;
  rec.set('used', pbDate(now));
  $app.save(rec);
}

/**
 * Delete the routes that no current leg needs and nobody has used for UNUSED_MS: legs that
 * changed or went, and the planner's results. (Visitors never got them; editors do not need
 * them either, and fewer stored positions is better.)
 * @param {Set<string>} keys  the trip's current leg keys
 * @param {number} now
 */
function prune(keys, now) {
  const old = $app.findRecordsByFilter('routes', 'used < {:cutoff}', 'used', 200, 0, { cutoff: pbDate(now - UNUSED_MS) });
  let n = 0;
  for (const r of old) if (r && !keys.has(r.getString('key'))) { $app.delete(r); n += 1; }
  return n;
}

/**
 * The cron job: compute the legs that need it, within PER_RUN requests.
 * @returns {{ done: number, pruned: number, legs: number, failed: number } | null}  null: another run is busy
 */
function run() {
  if (!claim()) return null;
  try {
    const trip = loadTrip();
    const timing = timingOf(trip);
    /** @type {Map<string, Leg>} */
    const legs = new Map();
    for (const leg of legsLib().tripLegs(trip)) if (leg.key && leg.spec && !legs.has(leg.key)) legs.set(leg.key, leg);
    const now = Date.now();
    let left = PER_RUN;
    let done = 0;
    let failed = 0;
    for (const [key, leg] of legs) {
      const rec = findByKey(key);
      if (rec && !due(rec, now)) { touch(rec, now); continue; }
      if (left <= 0) break;
      const out = compute(leg, timing);
      left -= out.requests;
      save(rec, leg, out, Date.now());
      done += 1;
      if (out.status === 'error') failed += 1;
      // FOSSGIS is down: stop here, the next run tries again
      if (out.status === 'error' && out.requests > 0 && failed >= 3) break;
    }
    const pruned = prune(new Set(legs.keys()), now);
    if (done || pruned) console.log(`trip-routes: ${done} computed (${failed} failed), ${pruned} removed, ${legs.size} legs with a route`);
    return { done, pruned, legs: legs.size, failed };
  } finally {
    release();
  }
}

/**
 * GET /api/trip/legs: the stored routes of the trip's current legs, for the page (the move
 * cards' 參考 lines and the map), as { items: [{ key, parts }] }. Editors get every leg's
 * route. Visitors get only the legs public.js publicLegKeys picks (not to or from a hotel,
 * both ends 300 m or more from every hotel), and of those only routes whose own first and last
 * points are that far too. Old legs and the planner's results are never served here.
 * @param {core.RequestEvent} e
 */
function legRoutes(e) {
  const editor = e.hasSuperuserAuth() || (!!e.auth && e.auth.collection().name === 'editors');
  // the same answer while the trip and the stored routes are unchanged: one cheap look instead of
  // reading the whole trip and every route on each request (anyone may ask, robots included)
  const tripRec = $app.findRecordById('trip', TRIP_ID);
  const newest = $app.findRecordsByFilter('routes', '', '-updated', 1, 0)[0];
  const stamp = `${tripRec.getString('updated')}|${newest ? newest.getString('updated') : ''}|${$app.countRecords('routes')}`;
  const cacheKey = `trip2077.legs.${editor ? 'editor' : 'visitor'}`;
  const hit = $app.store().get(cacheKey);
  if (typeof hit === 'string' && hit.startsWith(`${stamp}\n`)) return e.blob(200, 'application/json', toBytes(hit.slice(stamp.length + 1)));
  const pub = /** @type {typeof import('./public.js')} */ (require(`${__hooks}/lib/public.js`));
  const L = legsLib();
  const trip = /** @type {Trip} */ (JSON.parse(tripRec.getString('data')));
  const full = /** @type {import('./public.js').Trip} */ (/** @type {unknown} */ (trip)); // the same record, typed as public.js reads it
  const legs = L.tripLegs(trip);
  const keys = editor ? new Set(legs.map((l) => l.key || '')) : pub.publicLegKeys(full, legs, L.distM);
  /** @type {{ key: string, parts: RoutePart[] }[]} */
  const items = [];
  for (const rec of $app.findRecordsByFilter('routes', "status = 'ok'", 'key', 0, 0)) {
    if (!rec || !keys.has(rec.getString('key'))) continue;
    /** @type {{ parts?: RoutePart[] }} */
    const data = JSON.parse(rec.getString('data') || '{}');
    const parts = Array.isArray(data.parts) ? data.parts : [];
    if (!parts.length || (!editor && pub.routeNearStay(full, parts, L.distM))) continue;
    items.push({ key: rec.getString('key'), parts });
  }
  const body = JSON.stringify({ items });
  $app.store().set(cacheKey, `${stamp}\n${body}`);
  return e.blob(200, 'application/json', toBytes(body));
}

/**
 * GET /api/trip/route?from=<place id>&to=<place id>&mode=<mode> (editors only): the route
 * between two places of the trip, from the stored routes or computed now. No coordinates in
 * the request: any other end goes through planAt (POST).
 * @param {core.RequestEvent} e
 */
function plan(e) {
  const q = e.requestInfo().query;
  const from = String(q.from || '');
  const to = String(q.to || '');
  const mode = String(q.mode || '');
  const L = legsLib();
  if (!ID.test(from) || !ID.test(to)) throw new BadRequestError('起點和終點要用行程地點的 id');
  if (!Object.hasOwn(L.ROUTING, mode)) throw new BadRequestError('交通方式不對');
  const trip = loadTrip();
  if (!Object.hasOwn(trip.places, from) || !Object.hasOwn(trip.places, to)) throw new BadRequestError('行程裡沒有這個地點');
  const leg = L.planLeg(trip.places, from, to, mode);
  if (typeof leg === 'string') return e.json(200, { ok: false, reason: leg });
  const key = leg.key || '';
  const now = Date.now();
  let rec = findByKey(key);
  // asked by a person: try a failed one again now (the cron run waits out its backoff)
  if (!rec || due(rec, now) || rec.getString('status') === 'error') {
    const out = compute(leg, timingOf(trip), WAIT_MAX_MS);
    // a stored route that only wanted a refresh is still good enough
    if (out.status === 'busy' && rec?.getString('status') !== 'ok') return e.json(200, { ok: false, reason: BUSY });
    if (out.status !== 'busy') { save(rec, leg, out, Date.now()); rec = findByKey(key); }
  } else {
    touch(rec, now);
  }
  const status = rec ? rec.getString('status') : 'error';
  if (!rec || status !== 'ok') {
    return e.json(200, { ok: false, reason: status === 'none' ? '路線服務找不到這段路線' : '路線服務暫時連不到，稍後再試' });
  }
  /** @type {{ parts?: RoutePart[] }} */
  const data = JSON.parse(rec.getString('data') || '{}');
  return e.json(200, {
    ok: true,
    key,
    m: mode,
    approx: leg.approx,
    a: leg.a,
    b: leg.b,
    fromSt: leg.fromSt || null,
    toSt: leg.toSt || null,
    parts: data.parts || [],
  });
}

/**
 * One end of a planned route as POST /api/trip/route takes it: a place of the trip by id, or a
 * point "@<longitude>,<latitude>" (a place found by search, or where the phone is), rounded to
 * 5 decimals (about 1 m). Null: a place of the trip without a position. A string: the reason
 * there is no route, for a point outside Thailand (the phone before the trip: an answer for the
 * planner to show, not an error).
 * @param {Trip} trip
 * @param {unknown} v
 * @param {string} which  起點 or 終點, for the message
 * @returns {LegPoint | null | string}
 */
function endAt(trip, v, which) {
  const s = typeof v === 'string' ? v : '';
  const m = POINT.exec(s);
  if (m) {
    const lng = Math.round(Number(m[1]) * 1e5) / 1e5;
    const lat = Math.round(Number(m[2]) * 1e5) / 1e5;
    if (!(lng >= BOX.w && lng <= BOX.e && lat >= BOX.s && lat <= BOX.n)) return `${which}不在泰國`;
    return { ll: [lng, lat], name: '' };
  }
  if (!ID.test(s)) throw new BadRequestError(`${which}要用行程地點的 id 或「@經度,緯度」`);
  if (!Object.hasOwn(trip.places, s)) throw new BadRequestError('行程裡沒有這個地點');
  return legsLib().placePoint(trip.places, s);
}

/**
 * POST /api/trip/route (editors only), body { from, to, mode }: the route for the planner when
 * an end is not a place of the trip, a place found by search or where the phone is ("@lng,lat",
 * endAt). The positions come in the body, so no URL and no log has them (nginx and PocketBase
 * log the request line only). Computed now and never stored: no routes record, nothing on
 * disk. The phone's position does go to FOSSGIS (from this server, which is what it sees), and
 * only because the editor asked for this route (the owner's choice on 2026-12-10).
 * @param {core.RequestEvent} e
 */
function planAt(e) {
  const body = /** @type {Record<string, unknown>} */ (e.requestInfo().body || {});
  const mode = typeof body.mode === 'string' ? body.mode : '';
  const L = legsLib();
  if (!Object.hasOwn(L.ROUTING, mode)) throw new BadRequestError('交通方式不對');
  const trip = loadTrip();
  const a = endAt(trip, body.from, '起點');
  const b = endAt(trip, body.to, '終點');
  if (typeof a === 'string' || typeof b === 'string') return e.json(200, { ok: false, reason: typeof a === 'string' ? a : b });
  if (!a || !b) return e.json(200, { ok: false, reason: '起點或終點沒有座標' });
  const leg = L.planLegAt(a, b, mode);
  if (typeof leg === 'string') return e.json(200, { ok: false, reason: leg });
  const out = compute(leg, timingOf(trip), WAIT_MAX_MS);
  if (out.status !== 'ok') return e.json(200, { ok: false, reason: out.status === 'busy' ? BUSY : out.status === 'none' ? '路線服務找不到這段路線' : '路線服務暫時連不到，稍後再試' });
  return e.json(200, {
    ok: true,
    m: mode,
    approx: leg.approx,
    a: leg.a,
    b: leg.b,
    fromSt: leg.fromSt || null,
    toSt: leg.toSt || null,
    parts: out.parts,
  });
}

/**
 * Handbook minutes from a move's `dur` text: '約 20 分' → 20, '30–40 分' → 35,
 * '5 站約 12 分' → 12; null when there is no time in minutes.
 * @param {unknown} dur
 */
function handbookMin(dur) {
  if (typeof dur !== 'string') return null;
  const range = /(\d+)\s*[–~-]\s*(\d+)\s*分/.exec(dur);
  if (range) return (Number(range[1]) + Number(range[2])) / 2;
  const one = /(\d+)\s*分/.exec(dur);
  return one ? Number(one[1]) : null;
}

/**
 * The check list for trip-routes report: every leg with its stored result, and the handbook
 * time when it gives one (rail: the ride alone, since that is what the handbook counts).
 * car: routed as a car (OSRM's time leaves out traffic and the wait for the car).
 * @returns {{ day: number, t: string, m: string, h: string, from: string, to: string, st: string, status: string, km: number | null, min: number | null, ride: number | null, walk: number | null, n: number | null, x: number | null, hb: number | null, dur: string, diff: number | null, car: boolean, approx: boolean, straight: boolean }[]}
 */
function report() {
  const trip = loadTrip();
  const L = legsLib();
  const timing = timingOf(trip);
  return L.tripLegs(trip).map((leg) => {
    const it = trip.days[leg.day - 1].items[leg.idx];
    const rec = leg.key ? findByKey(leg.key) : null;
    const status = !leg.key ? (leg.profile ? '算不出（缺起點或終點）' : '示意（沒有路線）') : rec ? rec.getString('status') : '還沒算';
    /** @type {{ parts?: RoutePart[] }} */
    const data = rec ? JSON.parse(rec.getString('data') || '{}') : {};
    const parts = rec && rec.getString('status') === 'ok' ? data.parts || [] : [];
    const tot = parts.length ? L.routeTotals(parts, timing) : null;
    const ride = tot && leg.profile === 'rail' ? tot.n * timing.station + tot.x * timing.transfer : null;
    const min = tot ? Math.round(tot.s / 60) : null;
    const hb = handbookMin(it.dur);
    const mine = ride !== null ? ride : min;
    return {
      day: leg.day,
      t: typeof it.t === 'string' ? it.t : '',
      m: leg.m,
      h: String(it.h),
      from: leg.a ? leg.a.name : '?',
      to: leg.b ? leg.b.name : '?',
      st: leg.fromSt && leg.toSt ? `${leg.fromSt}→${leg.toSt}` : '',
      status,
      km: tot ? Math.round(tot.m / 100) / 10 : null,
      min,
      ride,
      walk: tot && leg.profile === 'rail' ? Math.round(tot.walk / 60) : null,
      n: tot && leg.profile === 'rail' ? tot.n : null,
      x: tot && leg.profile === 'rail' ? tot.x : null,
      hb,
      dur: typeof it.dur === 'string' ? it.dur : '',
      diff: hb && mine !== null ? Math.round(((mine - hb) / hb) * 100) : null,
      car: leg.profile === 'car',
      approx: leg.approx,
      straight: parts.some((p) => p.k === 'walk' && !!p.straight),
    };
  });
}

/** trip-routes rebuild: compute every stored route again (the next runs do it). */
function rebuild() {
  const all = $app.findRecordsByFilter('routes', '', '', 0, 0);
  let n = 0;
  for (const r of all) {
    if (!r) continue;
    r.set('stale', true);
    r.set('next', '');
    $app.save(r);
    n += 1;
  }
  return n;
}

module.exports = { VERSION, run, plan, planAt, legRoutes, report, rebuild, compute, handbookMin };
