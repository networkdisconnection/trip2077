/// <reference path="../../types/pocketbase-0.43.3.d.ts" />
// The public copy of the trip (README: 公開版). Visitors who are not logged in get the trip
// without what would let a stranger find or meet the traveller: hotel names, addresses, phones,
// positions and how to get into the rooms; flight numbers, airlines and flight times. The stored
// record never changes: trip.pb.js swaps this copy into each response (onRecordEnrich), so the
// API itself never carries the hidden values. The routes visitors may see are picked here too
// (publicLegKeys; served by routes.js legRoutes, the routes collection is for editors only).
// Pure functions only, so the tools run them in Node too (tools/pb-lib.mjs).
//
// The rule (README 公開版): visitors get only what the server has masked or picked for them;
// anything new is private until it is opened on purpose here.

const MASK = '█████';
const MASK_CODE = '██████';
const MASK_TIME = '██:██';
// Routes that start or end closer than this to a hotel are not shown to visitors (the same
// distance npm run audit:public counts as a leak).
const NEAR_STAY_M = 300;
// Text about getting into a room is masked as a whole.
const STAY_TEXT = /門鎖|押金|房東|密碼|入住方式|自助入住|check[ -]?in|訂房確認/i;
// In text about the airline's counters, the times give the flight times away.
const COUNTER = /櫃/;
const HHMM = /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g;

/**
 * @typedef {[number, number]} LngLat
 * @typedef {{ name: string, zh: string, cat: string, area: string, q: string, ll?: LngLat, approx?: boolean, within?: string, img?: string[], addr?: string, phone?: string, access?: string[] }} Place
 * @typedef {{ code: string, city: string, term?: string, time: string, plus?: string, place: string }} AirportEnd
 * @typedef {{ code: string, airline: string, date: string, from: AirportEnd, to: AirportEnd, dur: string, details: [string, string][] }} Flight
 * @typedef {{ city: string, dates: string, nights: number, checkin: string, checkout: string, room: string, breakfast: string, facilities: string[], notes: string[] }} StayInfo
 * @typedef {{ k: string, t?: string, dd?: number, m?: string, p?: string, from?: string, to?: string, h: string, d?: string }} Item
 * @typedef {{ n: number, date: string, base?: string, out: string, back: string, items: Item[] }} Day
 * @typedef {{ id: string, t: string, n?: string, links?: [string, string][] }} TodoItem
 * @typedef {{ groups: { items: TodoItem[] }[] }} TodoSection
 * @typedef {{ meta: { depart: string, returnDepart: string, returnArrive: string }, flights: Flight[], cities: Record<string, { zh: string }>, stays: string[], stayInfo: Record<string, StayInfo>, places: Record<string, Place>, days: Day[], todo: TodoSection[], public?: boolean }} Trip
 * @typedef {{ a: { place?: string } | null, b: { place?: string } | null, key: string | null }} LegLike
 * @typedef {LegLike & { day: number, idx: number }} PlacedLeg
 */

/** @param {string} s */
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * "Riverside Garden Hotel & Spa" → the name and each shorter run of its first words
 * ("Riverside Garden Hotel", "Riverside Garden", "Riverside"), down to one word of 4 letters or more.
 * @param {string} name
 * @returns {string[]}
 */
function namePrefixes(name) {
  const words = name.split(/\s+/).filter(Boolean);
  /** @type {string[]} */
  const out = [];
  for (let n = words.length; n >= 1; n -= 1) {
    const s = words.slice(0, n).join(' ').replace(/[\s&,.-]+$/, '');
    if (s.length >= 4 && !out.includes(s)) out.push(s);
  }
  return out;
}

/**
 * Local "YYYY-MM-DD HH:MM", `days` days after `date`.
 * @param {string} date  YYYY-MM-DD
 * @param {number} days
 * @param {string} hhmm
 */
function moment(date, days, hhmm) {
  const d = new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
  return `${d} ${hhmm}`;
}

/**
 * New ids for the hotels: their place ids are their names.
 * @param {Trip} t
 * @returns {Map<string, string>}
 */
function stayIds(t) {
  /** @type {Map<string, string>} */
  const ids = new Map();
  for (const id of t.stays) {
    const city = (t.stayInfo[id]?.city || 'x').toLowerCase();
    let n = `stay-${city}`;
    for (let i = 2; [...ids.values()].includes(n) || (Object.hasOwn(t.places, n) && !t.stays.includes(n)); i += 1) n = `stay-${city}-${i}`;
    ids.set(id, n);
  }
  return ids;
}

/**
 * What must not show in the public copy, longest first.
 * @param {Trip} t
 * @returns {string[]}
 */
function secretWords(t) {
  // short names the data uses without spelling them out anywhere
  const { ALIASES } = /** @type {typeof import('./private.js')} */ (require(`${__hooks}/lib/private.js`));
  /** @type {string[]} */
  const words = [...ALIASES];
  for (const id of t.stays) {
    const p = t.places[id];
    words.push(id);
    if (!p) continue;
    words.push(...namePrefixes(p.name), p.zh, p.q);
    if (p.addr) words.push(p.addr, p.addr.split(',')[0]);
    if (p.phone) words.push(p.phone, p.phone.replace(/[\s-]/g, ''));
  }
  for (const f of t.flights) {
    words.push(f.code, f.code.replace(/^([A-Z]+)0+/, '$1'), f.code.replace(/^([A-Z]+)/, '$1 '));
    // "範例航空 Example Airways": the Chinese name and the English name, each whole
    words.push(...(f.airline.match(/[㐀-鿿]+|[A-Za-z][A-Za-z .&'-]*[A-Za-z]/g) || []));
  }
  return [...new Set(words.map((w) => (w || '').trim()).filter((w) => w.length >= 2))].sort((a, b) => b.length - a.length);
}

/**
 * Apply `fn` to every string in `v` (object keys stay as they are, in their order).
 * @param {unknown} v
 * @param {(s: string, path: string[]) => string} fn
 * @param {string[]} path
 * @returns {unknown}
 */
function mapStrings(v, fn, path) {
  if (typeof v === 'string') return fn(v, path);
  if (Array.isArray(v)) return v.map((x, i) => mapStrings(x, fn, [...path, String(i)]));
  if (typeof v === 'object' && v !== null) {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = mapStrings(x, fn, [...path, k]);
    return out;
  }
  return v;
}

// Fields that hold ids or file names, never text: they are renamed, not masked.
const REF_KEYS = new Set(['id', 'p', 'from', 'to', 'base', 'within', 'fromSt', 'toSt', 'cat', 'city', 'k', 'm', 'dir', 'img']);

/**
 * The public copy of the trip: hotels reduced to their city, nights and photos; flights to
 * their date and airports; the rest of the text with hotel names, flight numbers, airlines and
 * counter times masked (█). Moves that start or end at a hotel are marked `atStay` (the page
 * draws no line and offers no navigation for them: their ends are not in the copy). Marked
 * `public: true`; the stored data is not touched.
 * @param {unknown} src  the stored trip
 * @param {(t: Trip) => PlacedLeg[]} [tripLegs]  legs.js tripLegs
 * @returns {Trip}
 */
function publicTrip(src, tripLegs) {
  const t = /** @type {Trip} */ (JSON.parse(JSON.stringify(src)));
  // the editors' Thai of the private strings (hotels, flights): not for visitors, whole
  delete /** @type {{ i18n?: unknown }} */ (t).i18n;
  const ids = stayIds(t);
  const words = secretWords(t);
  const secret = new RegExp(words.map(escape).join('|'), 'gi');
  const has = (/** @type {string} */ s) => { secret.lastIndex = 0; return secret.test(s); };
  const hide = (/** @type {string} */ s) => s.replace(secret, MASK);

  // Moves at a hotel, found on the full data (the copy has no hotel positions)
  if (tripLegs) {
    const stays = new Set(t.stays);
    /** @param {{ place?: string } | null} pt */
    const atHotel = (pt) => !!pt && !!pt.place && (stays.has(pt.place) || stays.has(t.places[pt.place]?.within || ''));
    for (const l of tripLegs(t)) {
      if (!atHotel(l.a) && !atHotel(l.b)) continue;
      const it = /** @type {Item & { atStay?: boolean }} */ (t.days.find((d) => d.n === l.day)?.items[l.idx]);
      if (it) it.atStay = true;
    }
  }

  // Hotels get new ids everywhere they are referred to
  /** @param {string | undefined} id */
  const ref = (id) => (id && ids.has(id) ? ids.get(id) : id);
  for (const d of t.days) {
    if (d.base) d.base = ref(d.base);
    for (const it of d.items) {
      if (it.p) it.p = ref(it.p);
      if (it.from) it.from = ref(it.from);
      if (it.to) it.to = ref(it.to);
    }
  }

  // Flight moments (local time at the airport), and the items and day times that fall on one
  /** @type {Set<string>} */
  const flightAt = new Set();
  for (const f of t.flights) {
    const day = f.date.replace(/\./g, '-');
    flightAt.add(moment(day, 0, f.from.time));
    flightAt.add(moment(day, f.to.plus === '+1' ? 1 : 0, f.to.time));
  }
  /** @param {string} date @param {string} v  a day's out / back: "00:20+1" */
  const dayTime = (date, v) => {
    const m = /^(\d\d:\d\d)([+-]1)?$/.exec(v);
    return m && flightAt.has(moment(date, m[2] ? Number(m[2]) : 0, m[1])) ? MASK_TIME : v;
  };
  const hotels = new Set(ids.values());
  for (const d of t.days) {
    d.out = dayTime(d.date, d.out);
    d.back = dayTime(d.date, d.back);
    for (const it of d.items) {
      if (it.t && (it.m === 'FLIGHT' || flightAt.has(moment(d.date, it.dd || 0, it.t)))) it.t = MASK_TIME;
      if (it.m === 'FLIGHT' && /** @type {{ dur?: string }} */ (it).dur) /** @type {{ dur?: string }} */ (it).dur = MASK;
      // how to get into the room (at the hotel's own stops; their ids are the new ones by now)
      if (it.p && hotels.has(it.p) && it.d && STAY_TEXT.test(it.d)) it.d = MASK;
    }
  }

  // To-do items about a hotel: the whole item, and no links to its pages
  for (const s of t.todo) {
    for (const g of s.groups) {
      for (const it of g.items) {
        if (has(it.t) || STAY_TEXT.test(it.t)) it.t = MASK;
        if (it.n && (has(it.n) || STAY_TEXT.test(it.n))) it.n = hide(it.n);
        if (it.links) it.links = it.links.filter(([label, url]) => !has(label) && !has(url));
        // ids keep check marks apart in the browser: no hotel name in them, still unique
        let id = it.id;
        for (const [old, neu] of ids) id = id.replace(new RegExp(escape(old), 'gi'), neu);
        it.id = id;
      }
    }
  }

  // Every other string: hotel names, flight numbers and airlines masked; counter times too
  const scrubbed = /** @type {Trip} */ (mapStrings(t, (s, path) => {
    if (REF_KEYS.has(path[path.length - 1]) || REF_KEYS.has(path[path.length - 2])) return s;
    if (path[0] === 'stays' || path[0] === 'stayInfo' || path[0] === 'flights') return s;
    if (/門鎖|押金|房東|密碼/.test(s)) return MASK;
    if (path[0] === 'intel' && path[1] === 'tips' && has(s)) return MASK;
    let out = hide(s);
    if (COUNTER.test(out)) out = out.replace(HHMM, MASK_TIME);
    return out;
  }, []));

  // Hotels: new ids, city name, nights and photos only
  /** @type {Record<string, StayInfo>} */
  const stayInfo = {};
  for (const [id, s] of Object.entries(scrubbed.stayInfo)) {
    stayInfo[ids.get(id) || id] = { city: s.city, dates: MASK, nights: s.nights, checkin: MASK, checkout: MASK, room: MASK, breakfast: MASK, facilities: [], notes: [] };
  }
  /** @type {Record<string, Place>} */
  const places = {};
  for (const [id, p] of Object.entries(scrubbed.places)) {
    const neu = ids.get(id);
    if (neu) {
      const city = t.stayInfo[id]?.city || '';
      places[neu] = { name: `${t.cities[city]?.zh || ''}住宿`, zh: '', cat: p.cat, area: '', q: '', img: p.img || [] };
    } else {
      places[id] = p.within && ids.has(p.within) ? { ...p, within: ids.get(p.within) } : p;
    }
  }

  // Flights: direction, date and airports only
  const flights = scrubbed.flights.map((f) => ({
    ...f,
    code: MASK_CODE,
    airline: MASK,
    from: { code: f.from.code, city: f.from.city, time: MASK_TIME, place: MASK },
    to: { code: f.to.code, city: f.to.city, time: MASK_TIME, place: MASK },
    dur: MASK,
    details: [],
  }));
  const meta = { ...scrubbed.meta, depart: MASK, returnDepart: MASK, returnArrive: MASK };

  return { ...scrubbed, meta, flights, stays: scrubbed.stays.map((id) => ids.get(id) || id), stayInfo, places, public: true };
}

/**
 * Route keys of the legs that start or end at a hotel (or at a place inside one).
 * @param {Trip} trip  the stored trip
 * @param {LegLike[]} legs  legs.js tripLegs(trip)
 * @returns {string[]}
 */
function hotelLegKeys(trip, legs) {
  const stays = new Set(trip.stays);
  /** @param {{ place?: string } | null} pt */
  const atHotel = (pt) => !!pt && !!pt.place && (stays.has(pt.place) || stays.has(trip.places[pt.place]?.within || ''));
  /** @type {string[]} */
  const keys = [];
  for (const l of legs) if (l.key && (atHotel(l.a) || atHotel(l.b))) keys.push(l.key);
  return keys;
}

/**
 * Where the hotels are (the stored trip: the public copy has no positions).
 * @param {Trip} trip
 * @returns {LngLat[]}
 */
function stayPoints(trip) {
  /** @type {LngLat[]} */
  const out = [];
  for (const id of trip.stays) {
    const ll = trip.places[id]?.ll;
    if (ll) out.push(ll);
  }
  return out;
}

/**
 * Metres from a point to the nearest hotel (Infinity without hotels).
 * @param {LngLat[]} stays  stayPoints(trip)
 * @param {LngLat} ll
 * @param {(a: LngLat, b: LngLat) => number} distM  geo.js distM
 */
function stayDist(stays, ll, distM) {
  let d = Infinity;
  for (const s of stays) d = Math.min(d, distM(ll, s));
  return d;
}

/**
 * The legs whose stored routes visitors may get (routes.js legRoutes; npm run audit:public
 * checks the answer): not a move to or from a hotel, and both ends farther than NEAR_STAY_M
 * from every hotel. A hotel leg is left out whole: a route with only its ends cut off would
 * still end in a ring around the hotel. Everything else stays private.
 * @param {Trip} trip  the stored trip
 * @param {(LegLike & { a: { place?: string, ll: LngLat } | null, b: { place?: string, ll: LngLat } | null })[]} legs  legs.js tripLegs(trip)
 * @param {(a: LngLat, b: LngLat) => number} distM
 * @returns {Set<string>}
 */
function publicLegKeys(trip, legs, distM) {
  const hotel = new Set(hotelLegKeys(trip, legs));
  const stays = stayPoints(trip);
  /** @type {Set<string>} */
  const keys = new Set();
  for (const l of legs) {
    if (!l.key || hotel.has(l.key) || !l.a || !l.b) continue;
    if (stayDist(stays, l.a.ll, distM) < NEAR_STAY_M || stayDist(stays, l.b.ll, distM) < NEAR_STAY_M) continue;
    keys.add(l.key);
  }
  return keys;
}

/**
 * Whether a stored route starts or ends near a hotel (its own first and last points: a walk to
 * a station can start somewhere else than the leg's place).
 * @param {Trip} trip  the stored trip
 * @param {{ k: string, c?: LngLat[] }[]} parts  RouteParts
 * @param {(a: LngLat, b: LngLat) => number} distM
 */
function routeNearStay(trip, parts, distM) {
  const pts = parts.flatMap((p) => p.c || []);
  if (!pts.length) return false;
  const stays = stayPoints(trip);
  return stayDist(stays, pts[0], distM) < NEAR_STAY_M || stayDist(stays, pts[pts.length - 1], distM) < NEAR_STAY_M;
}

module.exports = { MASK, MASK_TIME, NEAR_STAY_M, publicTrip, secretWords, hotelLegKeys, stayPoints, stayDist, publicLegKeys, routeNearStay };
