// Transport legs of the trip (README 路線): where each move item starts and ends, how its
// route is found, and the key it is stored under (PocketBase collection `routes`, filled by
// pb_hooks/lib/routes.js every 5 minutes). No DOM or Node APIs: the page, tools/ and
// PocketBase (pb_hooks/lib/legs.js, bundled by tools/build-validator.mjs) run this same code,
// so they always agree on the keys.
import { distM } from './geo.js';
import { RAIL_VERSION, STATIONS } from './stations.js';

/** @typedef {import('./types.js').Mode} Mode */
/** @typedef {import('./types.js').LngLat} LngLat */
/** @typedef {import('./types.js').RawPlace} RawPlace */
/** @typedef {import('./types.js').RawItem} RawItem */
/** @typedef {import('./types.js').RawMove} RawMove */
/** @typedef {import('./types.js').RailSys} RailSys */
/** @typedef {import('./types.js').RailTiming} RailTiming */
/** @typedef {import('./types.js').LegPoint} LegPoint */
/** @typedef {import('./types.js').Leg} Leg */
/** @typedef {import('./types.js').Gap} Gap */
/** @typedef {import('./types.js').RoutePart} RoutePart */

/**
 * How each mode is routed. foot / car: FOSSGIS OSRM; rail: the rail graph, with walks to and
 * from the stations; null: no route (the map keeps the arc, marked 示意). approx: a car route
 * stands in for the real one (bus, tuk-tuk, songthaew), marked 近似. travel: Google Maps'
 * travelmode for the 導航 button.
 * @type {Record<Mode, { profile: 'foot'|'car'|'rail'|null, approx: boolean, travel: 'walking'|'driving'|'transit'|null }>}
 */
export const ROUTING = {
  WALK: { profile: 'foot', approx: false, travel: 'walking' },
  GRAB: { profile: 'car', approx: false, travel: 'driving' },
  TAXI: { profile: 'car', approx: false, travel: 'driving' },
  MOTO: { profile: 'car', approx: false, travel: 'driving' },
  TUKTUK: { profile: 'car', approx: true, travel: 'driving' },
  SONGTHAEW: { profile: 'car', approx: true, travel: 'driving' },
  BUS: { profile: 'car', approx: true, travel: 'transit' },
  BTS: { profile: 'rail', approx: false, travel: 'transit' },
  MRT: { profile: 'rail', approx: false, travel: 'transit' },
  ARL: { profile: 'rail', approx: false, travel: 'transit' },
  BOAT: { profile: null, approx: false, travel: 'transit' },
  FLIGHT: { profile: null, approx: false, travel: null },
};

/** The rail timing when the data has none yet (README 路線: 2 minutes, 5 minutes). */
export const RAIL_DEFAULT = { station: 2, transfer: 5 };

/**
 * @param {Mode} m
 * @returns {m is RailSys}
 */
export const isRail = (m) => m === 'BTS' || m === 'MRT' || m === 'ARL';

/**
 * A place as a leg end: its own position, or that of the place it is in. Null when it has
 * none, or is off the map (Taiwan).
 * @param {Record<string, RawPlace>} places
 * @param {string} id
 * @returns {LegPoint | null}
 */
export function placePoint(places, id) {
  const p = places[id];
  if (!p) return null;
  const base = p.within ? places[p.within] : p;
  if (!base || base.offmap || !base.ll) return null;
  return { ll: base.ll, name: p.name, place: id };
}

/**
 * @param {string} id  station id
 * @returns {LegPoint | null}
 */
export function stationPoint(id) {
  const s = STATIONS[id];
  return s ? { ll: s.ll, name: s.short || s.name, st: id } : null;
}

/**
 * Where a move ends when its `to` is not set: the next place on the timeline. When another
 * move comes first, the two meet at a station (the end of this ride, or the start of the next
 * one) or where the next move says it starts.
 * @param {Record<string, RawPlace>} places
 * @param {RawItem[]} items
 * @param {number} idx
 * @param {RawMove} it
 * @returns {{ b: LegPoint | null, bBy: Leg['bBy'] }}
 */
function endOf(places, items, idx, it) {
  const ride = isRail(it.m) && it.toSt ? stationPoint(it.toSt) : null;
  for (let j = idx + 1; j < items.length; j += 1) {
    const x = items[j];
    if (x.k === 'move') {
      if (x.from) return { b: placePoint(places, x.from), bBy: 'move' };
      if (ride) return { b: ride, bBy: 'station' };
      if (isRail(x.m) && x.fromSt) return { b: stationPoint(x.fromSt), bBy: 'move' };
      return { b: null, bBy: null };
    }
    if (x.k === 'alert' || !x.p) continue;
    const pt = placePoint(places, x.p);
    if (pt) return { b: pt, bBy: 'after' };
  }
  return ride ? { b: ride, bBy: 'station' } : { b: null, bBy: null };
}

/**
 * @param {LegPoint | null} p
 */
const at = (p) => (p ? `${p.ll[0].toFixed(5)},${p.ll[1].toFixed(5)}` : '-');

/**
 * What gets routed for a leg, as text (its hash is the routes key). Null: nothing to route.
 * @param {Omit<Leg, 'spec' | 'key'>} leg
 */
export function legSpec(leg) {
  if (leg.profile === 'rail') {
    if (!leg.fromSt || !leg.toSt || leg.fromSt === leg.toSt || !STATIONS[leg.fromSt] || !STATIONS[leg.toSt]) return null;
    return `v1|rail|${at(leg.a)}|${leg.fromSt}|${leg.toSt}|${at(leg.b)}|${RAIL_VERSION}`;
  }
  if (!leg.profile || !leg.a || !leg.b || distM(leg.a.ll, leg.b.ll) < 30) return null;
  return `v1|${leg.profile}|${at(leg.a)}|${at(leg.b)}`;
}

/**
 * 64-bit hash of a text as 16 hex digits (cyrb53's two lanes, both kept). The page and
 * PocketBase must get the same answer, so: integers only, no crypto API (http has none).
 * @param {string} s
 */
export function hashKey(s) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/**
 * A leg with its spec and key filled in.
 * @param {Omit<Leg, 'spec' | 'key'>} base
 * @returns {Leg}
 */
function withKey(base) {
  const spec = legSpec(base);
  return { ...base, spec, key: spec ? hashKey(spec) : null };
}

/**
 * One day's legs (every move item, in order) and the changes of place that have no move item.
 * A move starts at its `from`, else where the timeline was before it; it ends at its `to`,
 * else at the next place (endOf). Items without a place, or at a place without a position,
 * do not change where you are.
 * @param {Record<string, RawPlace>} places
 * @param {RawItem[]} items
 * @param {number} day  the day's number
 * @returns {{ legs: Leg[], gaps: Gap[] }}
 */
export function dayLegs(places, items, day) {
  /** @type {Leg[]} */
  const legs = [];
  /** @type {Gap[]} */
  const gaps = [];
  /** @type {LegPoint | null} */
  let here = null;
  items.forEach((it, idx) => {
    if (it.k === 'move') {
      const r = ROUTING[it.m] || ROUTING.WALK;
      /** @type {LegPoint | null} */
      let a = null;
      /** @type {Leg['aBy']} */
      let aBy = null;
      if (it.from) { a = placePoint(places, it.from); aBy = a ? 'field' : null; }
      else if (here) { a = here; aBy = 'before'; }
      else if (isRail(it.m) && it.fromSt) { a = stationPoint(it.fromSt); aBy = a ? 'station' : null; }
      const end = it.to ? { b: placePoint(places, it.to), bBy: /** @type {Leg['bBy']} */ ('field') } : endOf(places, items, idx, it);
      /** @type {Omit<Leg, 'spec' | 'key'>} */
      const base = { day, idx, m: it.m, profile: r.profile, approx: r.approx, a, b: end.b, aBy, bBy: end.b ? end.bBy : null };
      if (isRail(it.m)) {
        if (it.fromSt) base.fromSt = it.fromSt;
        if (it.toSt) base.toSt = it.toSt;
      }
      const leg = withKey(base);
      legs.push(leg);
      here = leg.b || (leg.toSt ? stationPoint(leg.toSt) : null);
      return;
    }
    if (it.k === 'alert' || !it.p) return;
    const pt = placePoint(places, it.p);
    if (!pt) return;
    if (here && distM(here.ll, pt.ll) > 30) gaps.push({ day, a: here, b: pt });
    here = pt;
  });
  return { legs, gaps };
}

/**
 * Every leg of the trip, day by day.
 * @param {{ places: Record<string, RawPlace>, days: { n: number, items: RawItem[] }[] }} trip
 * @returns {Leg[]}
 */
export function tripLegs(trip) {
  return trip.days.flatMap((d) => dayLegs(trip.places, d.items, d.n).legs);
}

/**
 * The stations of one system nearest to a position, nearest first.
 * @param {LngLat} ll
 * @param {RailSys} sys
 */
export function nearestStations(ll, sys) {
  return Object.entries(STATIONS).filter(([, s]) => s.sys === sys)
    .map(([id, s]) => ({ id, m: Math.round(distM(ll, s.ll)) }))
    .sort((x, y) => x.m - y.m);
}

/**
 * A leg between two places of the trip, for the planner (GET /api/trip/route): planLegAt.
 * @param {Record<string, RawPlace>} places
 * @param {string} from  place id
 * @param {string} to    place id
 * @param {Mode} m
 * @returns {Leg | string}  the leg, or why there is none (for the planner to show)
 */
export function planLeg(places, from, to, m) {
  const r = ROUTING[m];
  if (!r || !r.profile) return '這種交通方式沒有路線可以算';
  const a = placePoint(places, from);
  const b = placePoint(places, to);
  if (!a || !b) return '起點或終點沒有座標';
  return planLegAt(a, b, m);
}

/**
 * A leg between any two points, for the planner: places of the trip, a place found by search,
 * or where the phone is (POST /api/trip/route). Stations are the ones nearest to each end.
 * @param {LegPoint} a
 * @param {LegPoint} b
 * @param {Mode} m
 * @returns {Leg | string}  the leg, or why there is none (for the planner to show)
 */
export function planLegAt(a, b, m) {
  const r = ROUTING[m];
  if (!r || !r.profile) return '這種交通方式沒有路線可以算';
  /** @type {Omit<Leg, 'spec' | 'key'>} */
  const base = { day: 0, idx: 0, m, profile: r.profile, approx: r.approx, a, b, aBy: 'field', bBy: 'field' };
  if (isRail(m)) {
    const s1 = nearestStations(a.ll, m)[0];
    const s2 = nearestStations(b.ll, m)[0];
    if (!s1 || s1.m > 3000 || !s2 || s2.m > 3000) return `起點或終點 3 公里內沒有 ${m} 車站`;
    if (s1.id === s2.id) return `兩地最近的 ${m} 車站都是 ${STATIONS[s1.id].name}，走路比較快`;
    base.fromSt = s1.id;
    base.toSt = s2.id;
  }
  const leg = withKey(base);
  return leg.spec ? leg : '起點和終點太近，不用算路線';
}

/**
 * Totals of a stored route: metres; seconds (rail rides by the trip's timing, the rest as
 * OSRM says); seconds on foot; stations travelled; changes of line.
 * @param {RoutePart[]} parts
 * @param {RailTiming} timing
 */
export function routeTotals(parts, timing) {
  let m = 0;
  let s = 0;
  let walk = 0;
  let n = 0;
  let x = 0;
  for (const p of parts) {
    if (p.k === 'x') { x += 1; continue; }
    m += p.m;
    if (p.k === 'rail') { n += p.n; continue; }
    s += p.s;
    if (p.k === 'walk') walk += p.s;
  }
  s += (n * timing.station + x * timing.transfer) * 60;
  return { m, s, walk, n, x };
}

/**
 * Google Maps directions to a point (no origin: Google uses where the phone is), or null for
 * modes Google cannot route (flights).
 * @param {LngLat} ll
 * @param {Mode} m
 */
export function gmapsDir(ll, m) {
  const travel = ROUTING[m]?.travel;
  if (!travel) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${ll[1]},${ll[0]}&travelmode=${travel}`;
}
