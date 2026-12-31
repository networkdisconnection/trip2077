// The stored routes of the trip's legs (computed by pb_hooks/lib/routes.js, read from /api/trip/legs:
// visitors get only the legs away from the hotels).
// Loaded once after the itinerary; the log's move cards and the map listen for
// 'trip2077:routes' and fill in what they can. Without routes (PocketBase or FOSSGIS down,
// not computed yet) they keep what they had: no 參考 line, the arc on the map.
import { SEP, tr } from './i18n.js';
import { fetchRoutes } from './api.js';
import { RAIL_DEFAULT, routeTotals } from './legs.js';

/** @typedef {import('./types.js').Route} Route */
/** @typedef {import('./types.js').RoutePart} RoutePart */
/** @typedef {import('./types.js').RailTiming} RailTiming */

/** @type {Map<string, Route>} */
let byKey = new Map();
/** @type {Promise<void> | null} */
let loading = null;

/** Fetch the routes (once); fires 'trip2077:routes' when they are in. */
export function loadRoutes() {
  loading ||= fetchRoutes().then((list) => {
    byKey = new Map(list.map((r) => [r.key, r]));
    document.dispatchEvent(new CustomEvent('trip2077:routes'));
  }).catch((err) => { console.warn('[routes]', err); });
  return loading;
}

/**
 * @param {string | null | undefined} key
 * @returns {Route | undefined}
 */
export const routeOf = (key) => (key ? byKey.get(key) : undefined);

/** @param {number} m */
export function km(m) {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return m < 10000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`;
}

/** @param {number} s */
export const mins = (s) => tr('{n} 分', { n: Math.max(1, Math.round(s / 60)) });

/**
 * The 參考 line of a route (move cards, planner): distance and time, rail as stations and
 * changes. A car time is for open roads with the car already there, and says so.
 * @param {RoutePart[]} parts
 * @param {RailTiming | undefined} timing
 */
export function routeText(parts, timing) {
  const t = routeTotals(parts, timing || RAIL_DEFAULT);
  if (t.n) {
    const ride = t.n * (timing || RAIL_DEFAULT).station + t.x * (timing || RAIL_DEFAULT).transfer;
    return [tr('{n} 站', { n: t.n }), t.x ? tr('・轉 {x} 次', { x: t.x }) : '', tr('・約 {t}', { t: mins(ride * 60) }), t.walk ? tr('＋步行 {t}', { t: mins(t.walk) }) : '', `${SEP}${km(t.m)}`].join('');
  }
  const walk = parts.every((p) => p.k === 'walk');
  const car = parts.some((p) => p.k === 'car');
  return [walk ? tr('步行 ') : '', km(t.m), tr('・約 {t}', { t: mins(t.s) }), car ? tr('（不含塞車和等車）') : ''].join('');
}
