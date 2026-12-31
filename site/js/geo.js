// Geometry helpers for the map: distances and schematic arcs (Web Mercator).

/** @typedef {import('./types.js').LngLat} LngLat */

/** @param {number} lng */
const mercX = (lng) => (lng + 180) / 360;
/** @param {number} lat */
const mercY = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
/** @param {number} x */
const unX = (x) => x * 360 - 180;
/** @param {number} y */
const unY = (y) => (180 / Math.PI) * Math.atan(Math.sinh(Math.PI - 2 * Math.PI * y));

/**
 * Quadratic Bézier between two points, bent sideways: schematic only, not a route.
 * @param {LngLat} a
 * @param {LngLat} b
 * @returns {LngLat[]}
 */
export function arc(a, b, bend = 0.22, n = 48) {
  const ax = mercX(a[0]), ay = mercY(a[1]), bx = mercX(b[0]), by = mercY(b[1]);
  const cx = (ax + bx) / 2 - (by - ay) * bend;
  const cy = (ay + by) / 2 + (bx - ax) * bend;
  /** @type {LngLat[]} */
  const pts = [];
  for (let i = 0; i <= n; i += 1) {
    const t = i / n, u = 1 - t;
    pts.push([unX(u * u * ax + 2 * u * t * cx + t * t * bx), unY(u * u * ay + 2 * u * t * cy + t * t * by)]);
  }
  return pts;
}

/**
 * Approximate distance in metres (equirectangular; fine at city scale).
 * @param {LngLat} a
 * @param {LngLat} b
 */
export function distM(a, b) {
  const r = Math.PI / 180;
  const x = (b[0] - a[0]) * r * Math.cos(((a[1] + b[1]) / 2) * r);
  const y = (b[1] - a[1]) * r;
  return Math.sqrt(x * x + y * y) * 6371000;
}
