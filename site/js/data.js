// Loads the trip from PocketBase and builds the page model from it (the loaded data is not
// modified). The last good copy is kept on the device, so a failed load can still show the
// itinerary.
import { dropFullCopy, fetchTrip, session } from './api.js';
import { dayLabel, loadContent, tr, translateTrip } from './i18n.js';
import { distM } from './geo.js';
import { dayLegs } from './legs.js';
import { pad2 } from './util.js';
import { K, store } from './store.js';

/** @typedef {import('./types.js').Trip} Trip */
/** @typedef {import('./types.js').Model} Model */
/** @typedef {import('./types.js').Place} Place */
/** @typedef {import('./types.js').Pin} Pin */
/** @typedef {import('./types.js').Day} Day */
/** @typedef {import('./types.js').Item} Item */
/** @typedef {import('./types.js').LngLat} LngLat */
/** @typedef {import('./types.js').RawPlace} RawPlace */

/** @typedef {import('./types.js').LoadResult} LoadResult */

/**
 * Cheap shape check before trusting parsed JSON (the full JSON Schema runs at check time).
 * @param {unknown} v
 * @returns {v is Trip}
 */
function looksLikeTrip(v) {
  if (typeof v !== 'object' || v === null) return false;
  const t = /** @type {Record<string, unknown>} */ (v);
  return typeof t.meta === 'object' && t.meta !== null
    && Array.isArray(t.days) && t.days.length > 0
    && typeof t.places === 'object' && t.places !== null
    && ['categories', 'flights', 'stays', 'todo', 'emergency'].every((k) => Array.isArray(t[k]));
}

/**
 * The copy saved after the last good load. full: it is the editor's copy (not the public one).
 * @param {unknown} v
 * @returns {v is { savedAt: number, trip: Trip, updated?: string, full?: boolean }}
 */
function isCachedTrip(v) {
  return typeof v === 'object' && v !== null
    && typeof Reflect.get(v, 'savedAt') === 'number' && looksLikeTrip(Reflect.get(v, 'trip'));
}

/**
 * Fetch the trip record; on any failure fall back to the copy saved after the last good load.
 * @returns {Promise<LoadResult>}
 */
export async function loadTrip() {
  // not logged in (logged out, or PocketBase refused the token): keep no full copy on this device.
  // Logged in: the token is renewed once the page is drawn (main.js); no connection, a time-out,
  // Cloudflare's check or a server error keep the log-in and the full copy, shown with the reason.
  if (!session()) dropFullCopy();
  // the trip's translations (Thai only, site/js/i18n.js), fetched alongside the trip
  const words = loadContent();
  /** @type {unknown} */
  let error;
  try {
    const { data, updated } = await fetchTrip();
    if (!looksLikeTrip(data)) throw new Error(tr('格式不符'));
    await words;
    const model = prepare(translateTrip(data));
    store.set(K.trip, { savedAt: Date.now(), trip: data, updated, full: data.public !== true });
    return { model, raw: data, updated, from: 'network' };
  } catch (err) {
    error = err;
  }
  const cached = store.get(K.trip, null, isCachedTrip);
  // the editor's full copy is shown only while logged in
  if (cached && (cached.trip.public === true || session())) {
    try {
      await words;
      return { model: prepare(translateTrip(cached.trip)), raw: cached.trip, from: 'cache', savedAt: cached.savedAt, error };
    } catch { /* the saved copy is unusable too */ }
  }
  return { model: null, from: null, error };
}

/**
 * Short marker label for a place name.
 * @param {RawPlace} p
 */
export function shortName(p) {
  return p.name.split(/ – | by |, /)[0].replace(/ (?:Hotel|Weekend Market|Railway Market|Floating Market)\b.*$/, '');
}

/**
 * Builds the page model: places with their visits and map positions, numbered map pins, the
 * visiting path and the legs (where each move starts and ends) for every day, and the pins
 * for the ALL view.
 * @param {Trip} raw
 * @returns {Model}
 */
export function prepare(raw) {
  const cats = Object.fromEntries(raw.categories.map((c) => [c.id, c]));
  /** @type {Record<string, Place>} */
  const P = {};
  for (const [id, p] of Object.entries(raw.places)) P[id] = { ...p, id, days: [], pin: id, pos: null };
  for (const p of Object.values(P)) {
    const base = p.within ? P[p.within] : p;
    p.pin = base.id;
    p.pos = !base.offmap && base.ll ? base.ll : null;
  }

  const days = raw.days.map((day) => {
    /** @type {Map<string, string>} */
    const labels = new Map();
    /** @type {Pin[]} */
    const pins = [];
    /** @type {LngLat[]} */
    const route = [];
    let n = 0;
    /** @param {string} pid */
    const touch = (pid) => {
      const p = P[pid];
      if (!p || !p.pos) return;
      const pos = p.pos;
      const pin = P[p.pin];
      if (!labels.has(pin.id)) {
        const hq = pin.cat === 'stay';
        const label = hq ? 'H' : pad2(++n);
        labels.set(pin.id, label);
        pins.push({ id: pin.id, label, hq, pos, name: pin.name, short: shortName(pin), cat: pin.cat });
      }
      const last = route[route.length - 1];
      if (!last || distM(last, pos) > 30) route.push(pos);
    };
    /** @type {Item[]} */
    const items = day.items.map((it, idx) => ({ ...it, uid: `d${day.n}-${idx}` }));
    for (const it of items) {
      if (it.k === 'move') { if (it.from) touch(it.from); if (it.to) touch(it.to); continue; }
      if (it.k === 'alert' || !it.p) continue;
      if (it.k === 'stop') P[it.p].days.push({ n: day.n, t: it.t || '', dd: it.dd || 0, uid: it.uid });
      touch(it.p);
    }
    for (const it of items) {
      if (it.k !== 'stop' || !it.p) continue;
      const p = P[it.p];
      if (P[p.pin].offmap) it.num = 'OFF';
      else if (!p.pos) it.num = 'NA';
      else it.num = labels.get(p.pin);
      it.hq = it.num === 'H';
    }
    // the public copy has no hotel positions: moves at a hotel get no line and no navigation
    const { legs: all, gaps } = dayLegs(raw.places, day.items, day.n);
    const legs = raw.public ? all.filter((leg) => !Reflect.get(day.items[leg.idx], 'atStay')) : all;
    for (const leg of legs) {
      const it = items[leg.idx];
      if (it.k === 'move') it.leg = leg;
    }
    return { ...day, items, pins, path: route, count: pins.filter((x) => !x.hq).length, legs, gaps };
  });

  for (const p of Object.values(P)) for (const n of p.refDays || []) p.days.push({ n, t: '', dd: 0, uid: null, ref: true });
  /** @type {Pin[]} */
  const allPins = [];
  for (const p of Object.values(P)) {
    if (p.within || !p.pos) continue;
    allPins.push({ id: p.id, label: '', pos: p.pos, name: p.name, short: shortName(p), cat: p.cat, hq: p.cat === 'stay' });
  }
  return { ...raw, places: P, days, cats, allPins };
}

/**
 * Absolute time of a timeline item, or null when it has no time.
 * @param {Day} day
 * @param {Item} it
 * @returns {number | null}
 */
export function itemTime(day, it) {
  if (it.k === 'alert' || !it.t) return null;
  const tz = it.tz || day.tz || '+07:00';
  return Date.parse(`${day.date}T${it.t}:00${tz}`) + (it.dd || 0) * 86400000;
}

/**
 * Trip day (1–12) for "now" by the Bangkok calendar (UTC+7, whatever the device's time zone),
 * or 0 outside the trip. After landing back in Taoyuan the trip is over, even on the last date.
 * @param {Model} D
 * @param {number} [now]
 */
export function tripDayNow(D, now = Date.now()) {
  if (now >= Date.parse(D.meta.returnArrive)) return 0;
  const ict = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
  return D.days.find((d) => d.date === ict)?.n || 0;
}

/**
 * Sort key for a visit: day, then the clock time shifted by its ±1 day marker.
 * @param {import('./types.js').Visit} r
 */
export function visitOrder(r) {
  const [hh, mm] = (r.t && !r.t.includes('█') ? r.t : '23:59').split(':').map(Number);
  return r.n * 3000 + (r.dd || 0) * 1440 + hh * 60 + mm;
}

/**
 * A place's visits as dates, "01/15（一）13:00" (like the hotel cards; Thai "1 ก.พ. (จ.) 13:00"). An item marked +1 / −1
 * belongs to its own date, so one moment written on two days (00:20+1 on day 1, 00:20 on day 2)
 * is listed once. perDate: one entry per date (the earliest visit; 備選 days only when there is
 * no visit), otherwise one per moment. In time order.
 * @param {Model} D
 * @param {import('./types.js').Visit[]} visits
 * @param {boolean} [perDate]
 * @returns {{ date: string, t: string, ref: boolean, uid: string | null }[]}
 */
export function visitDates(D, visits, perDate = false) {
  /** @type {Map<string, { date: string, t: string, ref: boolean, uid: string | null, sort: string, rank: string }>} */
  const out = new Map();
  for (const r of visits) {
    const day = D.days[r.n - 1];
    if (!day) continue;
    const dt = new Date(Date.parse(`${day.date}T00:00:00Z`) + (r.dd || 0) * 86400000);
    const iso = dt.toISOString().slice(0, 10);
    const t = r.t || '';
    const clock = t && !t.includes('█') ? t : '99:99'; // masked or none: after the timed ones
    const v = { date: dayLabel(dt), t, ref: !!r.ref, uid: r.uid, sort: `${iso} ${clock}`, rank: `${r.ref ? 1 : 0} ${clock}` };
    const key = perDate ? iso : `${iso} ${t.includes('█') ? '' : t}`;
    const prev = out.get(key);
    if (!prev || v.rank < prev.rank) out.set(key, v);
  }
  return [...out.values()].sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0))
    .map((v) => ({ date: v.date, t: v.t, ref: v.ref, uid: v.uid }));
}

