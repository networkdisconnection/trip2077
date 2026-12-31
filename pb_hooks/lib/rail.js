/// <reference path="../../types/pocketbase-0.43.3.d.ts" />
// Rides on the rail graph (pb_hooks/lib/rail-graph.js, built by tools/build-rail.mjs): the
// quickest way between two stations of one system by the trip's timing (minutes per station
// travelled, per change of line), as rides on one line each, with the changes between them.
// No PocketBase API here, so tools can run it too.

/**
 * @typedef {[number, number]} LngLat
 * @typedef {{ m: number, c: LngLat[] }} Edge
 * @typedef {{ key: string, sys: string, stations: string[], edges: Edge[] }} Line
 * @typedef {{ version: string, lines: Line[] }} Graph
 * @typedef {{ k: 'rail', line: string, n: number, m: number, c: LngLat[] } | { k: 'x', st: string }} RidePart
 */

/**
 * The ride along one line from position a to position b.
 * @param {Line} line
 * @param {number} a
 * @param {number} b
 * @returns {RidePart}
 */
function rideOn(line, a, b) {
  const step = a < b ? 1 : -1;
  /** @type {LngLat[]} */
  const c = [];
  let m = 0;
  for (let p = a; p !== b; p += step) {
    const e = line.edges[Math.min(p, p + step)];
    const pts = step > 0 ? e.c : [...e.c].reverse();
    for (const q of c.length ? pts.slice(1) : pts) c.push(q);
    m += e.m;
  }
  return { k: 'rail', line: line.key, n: Math.abs(b - a), m, c };
}

/**
 * Quickest path from one station to another on the lines of `sys` (Dijkstra; a stop is a
 * line and a position on it). The same station twice on a line (MRT Tha Phra) counts as a
 * change too: the loop and the extension use different platforms.
 * @param {Graph} graph
 * @param {string} from
 * @param {string} to
 * @param {string} sys
 * @param {{ station: number, transfer: number }} timing
 * @returns {RidePart[] | null}  null: no path (not on the same system)
 */
function ride(graph, from, to, sys, timing) {
  if (from === to) return null;
  const lines = graph.lines.filter((l) => l.sys === sys);
  /** @type {Map<string, [number, number][]>} */
  const at = new Map();
  lines.forEach((l, li) => l.stations.forEach((s, pos) => { at.set(s, [...(at.get(s) || []), [li, pos]]); }));
  /** @param {number} li @param {number} pos */
  const id = (li, pos) => `${li}|${pos}`;
  /** @type {Map<string, number>} */
  const best = new Map();
  /** @type {Map<string, string>} */
  const prev = new Map();
  /** @type {[number, number, number][]} */
  const queue = [];
  for (const [li, pos] of at.get(from) || []) { best.set(id(li, pos), 0); queue.push([0, li, pos]); }
  let end = '';
  while (queue.length) {
    queue.sort((x, y) => x[0] - y[0]);
    const [d, li, pos] = /** @type {[number, number, number]} */ (queue.shift());
    const here = id(li, pos);
    if (d > (best.get(here) ?? Infinity)) continue;
    const st = lines[li].stations[pos];
    if (st === to) { end = here; break; }
    /** @type {[number, number, number][]} */
    const next = [];
    if (pos > 0) next.push([li, pos - 1, timing.station]);
    if (pos < lines[li].stations.length - 1) next.push([li, pos + 1, timing.station]);
    for (const [lj, pj] of at.get(st) || []) if (lj !== li || pj !== pos) next.push([lj, pj, timing.transfer]);
    for (const [lj, pj, w] of next) {
      const k = id(lj, pj);
      if (d + w < (best.get(k) ?? Infinity)) { best.set(k, d + w); prev.set(k, here); queue.push([d + w, lj, pj]); }
    }
  }
  if (!end) return null;
  /** @type {[number, number][]} */
  const path = [];
  for (let k = end; k; k = prev.get(k) || '') path.unshift(/** @type {[number, number]} */ (k.split('|').map(Number)));
  /** @type {RidePart[]} */
  const parts = [];
  let i = 0;
  while (i < path.length - 1) {
    const [li, p0] = path[i];
    let j = i;
    while (j + 1 < path.length && path[j + 1][0] === li && Math.abs(path[j + 1][1] - path[j][1]) === 1) j += 1;
    if (j > i) parts.push(rideOn(lines[li], p0, path[j][1]));
    if (j + 1 < path.length) parts.push({ k: 'x', st: lines[li].stations[path[j][1]] });
    i = j + 1;
  }
  return parts;
}

module.exports = { ride };
