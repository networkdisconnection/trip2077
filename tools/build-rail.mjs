// Greater Bangkok's rail lines, from their OpenStreetMap route relations (LINES below): BTS, MRT
// and ARL for the map and the route planner (README 路線), SRT's red lines for the map only.
//   tools/osm/rail-routes.json   the OSM extract everything is built from (kept in the repo;
//                                fetched once from Overpass, refresh it with --fetch)
//   site/data/transit.json       the lines and stations as the map draws them
//   site/js/stations.js          the lines, and the stations one can ride to: name, system, lines,
//                                position (page and hooks)
//   pb_hooks/lib/rail-graph.js   each line's stations in order and the track between them
// Station ids are the official codes in lower case: BTS E4 Asok → e4, MRT BL23 → bl23,
// ARL A8 → a8, Siam (both BTS lines) → cen.
// Usage:
//   node tools/build-rail.mjs              build the three outputs from the extract
//   node tools/build-rail.mjs --check      fail if they are out of date
//   node tools/build-rail.mjs --import F   take the lines in F, a saved Overpass answer, into the
//                                          extract (lines that are not in F stay as they are)
//   node tools/build-rail.mjs --fetch      ask Overpass again for every line, then build
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const check = args.includes('--check');
const EXTRACT = 'tools/osm/rail-routes.json';
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const UA = 'trip2077/3.0 (rail graph, run by hand)';

/**
 * Station codes from `a` to `b` (either direction), e.g. range('E', 1, 3) → E1 E2 E3.
 * @param {string} p
 * @param {number} a
 * @param {number} b
 * @param {number} [width]  zero padding
 */
function range(p, a, b, width = 0) {
  const out = [];
  const step = a <= b ? 1 : -1;
  for (let i = a; step > 0 ? i <= b : i >= b; i += step) out.push(`${p}${String(i).padStart(width, '0')}`);
  return out;
}

// One direction of each line, and the station codes in that relation's stop order. N6 Sena
// Ruam is in the relation as stop_inactive (trains pass without stopping): its code keeps the
// count right and the station itself is left out. A line without codes is only drawn: SRT's red
// lines are no way to travel the trip knows (types.js Mode). The colour tells the lines apart on
// the map (site/js/map.js railLook), so two lines share one only when they belong together.
const LINES = [
  { key: 'sukhumvit', rel: 444651, sys: 'BTS', name: 'BTS Sukhumvit Line', zh: 'BTS Sukhumvit 線', color: '#8DFF3A', codes: [...range('N', 24, 1), 'CEN', ...range('E', 1, 23)] },
  { key: 'silom', rel: 2067854, sys: 'BTS', name: 'BTS Silom Line', zh: 'BTS Silom 線', color: '#19D98B', codes: ['W1', 'CEN', ...range('S', 1, 12)] },
  { key: 'gold', rel: 11681439, sys: 'BTS', name: 'BTS Gold Line', zh: 'BTS 金線', color: '#C8A04A', codes: range('G', 1, 3) },
  { key: 'blue', rel: 444659, sys: 'MRT', name: 'MRT Blue Line', zh: 'MRT 藍線', color: '#3B82FF', codes: [...range('BL', 1, 32, 2), 'BL01', ...range('BL', 33, 38, 2)] },
  { key: 'purple', rel: 6988563, sys: 'MRT', name: 'MRT Purple Line', zh: 'MRT 紫線', color: '#B05CFF', codes: range('PP', 1, 16, 2) },
  { key: 'yellow', rel: 15806897, sys: 'MRT', name: 'MRT Yellow Line', zh: 'MRT 黃線', color: '#FFB000', codes: range('YL', 1, 23, 2) },
  { key: 'pink', rel: 16740886, sys: 'MRT', name: 'MRT Pink Line', zh: 'MRT 粉紅線', color: '#FF6FB5', codes: range('PK', 1, 30, 2) },
  { key: 'impact', rel: 19149752, sys: 'MRT', name: 'MRT Pink Line (IMPACT Link)', zh: 'MRT 粉紅線支線', color: '#FF6FB5', codes: ['PK10', 'MT01', 'MT02'] },
  { key: 'arl', rel: 2148241, sys: 'ARL', name: 'Airport Rail Link', zh: 'ARL 機場快線', color: '#FF2D55', codes: range('A', 8, 1) },
  { key: 'darkred', rel: 13058384, sys: 'SRT', name: 'SRT Dark Red Line', zh: 'SRT 暗紅線', color: '#E4572E' },
  { key: 'lightred', rel: 13178788, sys: 'SRT', name: 'SRT Light Red Line', zh: 'SRT 淺紅線', color: '#E4572E' },
];
/** Where one changes between two lines of a system: the code on the later line → the station's id. */
const SAME = { G1: 's7', PP16: 'bl10', YL01: 'bl15', PK01: 'pp11' };
/** Names OSM does not have in English, or has longer than a map label should be. */
const NAME_EN = { 'จรัญฯ 13': 'Charan 13', 'Lak Hok (Rangsit U.)': 'Lak Hok' };
/** Stops that have had no name at all in OSM (12/31). */
const NAMELESS = { S1: 'Ratchadamri', S2: 'Sala Daeng', S3: 'Chong Nonsi' };
/** What the handbook calls a station. */
const SHORT = { BL23: 'QSNCC' };

const QUERY = `[out:json][timeout:120];relation(id:${LINES.map((l) => l.rel).join(',')});out body;>;out body qt;`;

/** @param {number} x */
const r6 = (x) => Math.round(x * 1e6) / 1e6;
/** @param {number} x */
const r5 = (x) => Math.round(x * 1e5) / 1e5;

/**
 * A member node that is a stop of the route: by role, or (the Silom relation lists some
 * stations without a role) by its tags.
 */
function isStop(member, node) {
  if (member.role.startsWith('stop')) return true;
  const t = node?.tags || {};
  return member.role === '' && (['station', 'stop_position'].includes(t.public_transport) || ['station', 'stop', 'halt'].includes(t.railway));
}

/**
 * Node ids of a route's ways joined into one line (ways may run either way).
 * @param {number[][]} ways
 */
function chain(ways) {
  let line = [...ways[0]];
  for (let i = 1; i < ways.length; i += 1) {
    const w = ways[i];
    if (i === 1 && (line[0] === w[0] || line[0] === w[w.length - 1])) line.reverse();
    if (line[line.length - 1] === w[0]) line = line.concat(w.slice(1));
    else if (line[line.length - 1] === w[w.length - 1]) line = line.concat([...w].reverse().slice(1));
    else throw new Error(`ways ${i - 1} and ${i} of the route do not meet`);
  }
  return line;
}

/** The extract from an Overpass answer: per relation, its stops and its track. old: the extract so far. */
function extractFrom(raw, old) {
  const nodes = new Map();
  const ways = new Map();
  const rels = new Map();
  for (const e of raw.elements) (e.type === 'node' ? nodes : e.type === 'way' ? ways : rels).set(e.id, e);
  return {
    comment: 'OpenStreetMap route relations of the rail lines on the map, trimmed for tools/build-rail.mjs',
    license: 'Data © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)',
    source: OVERPASS,
    query: QUERY,
    relations: LINES.map((L) => {
      const r = rels.get(L.rel);
      const kept = old?.relations.find((x) => x.id === L.rel);
      if (!r && kept) return kept;
      if (!r) throw new Error(`relation ${L.rel} (${L.name}) is missing from the Overpass answer`);
      const stops = r.members.filter((m) => m.type === 'node' && isStop(m, nodes.get(m.ref))).map((m) => {
        const n = nodes.get(m.ref);
        const t = n.tags || {};
        return { node: n.id, role: m.role, name: t['name:en'] || t.name || '', ref: t.ref || '', ll: [r6(n.lon), r6(n.lat)] };
      });
      const track = chain(r.members.filter((m) => m.type === 'way' && m.role === '').map((m) => ways.get(m.ref).nodes))
        .map((id) => [r6(nodes.get(id).lon), r6(nodes.get(id).lat)]);
      return { id: L.rel, name: r.tags.name || '', osmBase: raw.osm3s?.timestamp_osm_base || '', stops, track };
    }),
  };
}

/** The extract as text: readable, one stop per line, each track on one line. */
function extractText(ext) {
  const rels = ext.relations.map((r) => [
    '    {',
    `      "id": ${r.id},`,
    `      "name": ${JSON.stringify(r.name)},`,
    `      "osmBase": ${JSON.stringify(r.osmBase)},`,
    '      "stops": [',
    r.stops.map((s) => `        ${JSON.stringify(s)}`).join(',\n'),
    '      ],',
    `      "track": ${JSON.stringify(r.track)}`,
    '    }',
  ].join('\n'));
  const head = ['comment', 'license', 'source', 'query'].map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(ext[k])},`);
  return `{\n${head.join('\n')}\n  "relations": [\n${rels.join(',\n')}\n  ]\n}\n`;
}

// Flat projection around Bangkok: metres east / north. Good to well under 1% here.
const KX = 111320 * Math.cos((13.75 * Math.PI) / 180);
const KY = 110574;
const xy = ([lon, lat]) => [lon * KX, lat * KY];
const dist = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY);

/**
 * Douglas–Peucker in metres.
 * @param {number[][]} pts
 * @param {number} tol
 */
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const P = pts.map(xy);
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = P[a];
    const [bx, by] = P[b];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let far = -1;
    let at = -1;
    for (let i = a + 1; i < b; i += 1) {
      const d = Math.abs((bx - ax) * (ay - P[i][1]) - (ax - P[i][0]) * (by - ay)) / len;
      if (d > far) { far = d; at = i; }
    }
    if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * Where each stop meets the track, in order: the nearest point at or after the previous stop,
 * looking at most 12 km ahead (so the MRT loop's second Tha Phra cannot be matched first).
 * @returns {{ seg: number, t: number, along: number, off: number }[]}
 */
function project(track, stops) {
  const cum = [0];
  for (let i = 1; i < track.length; i += 1) cum.push(cum[i - 1] + dist(track[i - 1], track[i]));
  let from = { seg: 0, t: 0, along: 0 };
  return stops.map((s) => {
    const p = xy(s.ll);
    let best = null;
    for (let i = from.seg; i < track.length - 1; i += 1) {
      if (cum[i] - from.along > 12000) break;
      const a = xy(track[i]);
      const b = xy(track[i + 1]);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy || 1;
      let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
      t = Math.max(i === from.seg ? from.t : 0, Math.min(1, t));
      const off = Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
      if (!best || off < best.off) best = { seg: i, t, along: cum[i] + t * Math.sqrt(l2), off };
    }
    if (!best) throw new Error(`stop ${s.name}: no track ahead`);
    from = best;
    return best;
  });
}

/** The track from one projected stop to the next, as [lon, lat] points. */
function cut(track, a, b) {
  const at = (q) => {
    const p = track[q.seg];
    const n = track[q.seg + 1];
    return [p[0] + q.t * (n[0] - p[0]), p[1] + q.t * (n[1] - p[1])];
  };
  const pts = [at(a), ...track.slice(a.seg + 1, b.seg + 1), at(b)];
  return pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > 0.5);
}

/** @param {number[]} p */
const p5 = (p) => [r5(p[0]), r5(p[1])];

/** Stations and lines from the extract. */
function build(ext) {
  /** @type {Map<string, { name: string, short?: string, sys: string, lines: string[], ll: number[] }>} */
  const stations = new Map();
  const lines = [];
  const info = {};
  const drawn = [];
  for (const L of LINES) {
    const r = ext.relations.find((x) => x.id === L.rel);
    if (!r) throw new Error(`${EXTRACT}: relation ${L.rel} (${L.name}) is missing`);
    if (L.codes && r.stops.length !== L.codes.length) throw new Error(`${L.name}: ${r.stops.length} stops in OSM, ${L.codes.length} codes here`);
    info[L.key] = { name: L.name, zh: L.zh, sys: L.sys, color: L.color };
    drawn.push({ type: 'Feature', properties: { sys: L.sys, line: L.name, color: L.color }, geometry: { type: 'LineString', coordinates: simplify(r.track, 3).map(p5) } });
    /** @param {string} name @param {number[]} ll */
    const dot = (name, ll) => { drawn.push({ type: 'Feature', properties: { sys: L.sys, name, color: L.color }, geometry: { type: 'Point', coordinates: ll } }); };
    const used = [];
    r.stops.forEach((s, i) => {
      if (s.role === 'stop_inactive') return;
      const name = NAME_EN[s.name] || s.name || NAMELESS[L.codes?.[i]] || '';
      if (!/^[A-Za-z0-9 .'-]+$/.test(name)) throw new Error(`${L.name}: stop ${i + 1} has no English name (${s.name})`);
      if (!L.codes) { dot(name, p5(s.ll)); return; }
      const code = L.codes[i];
      // some stops have their platform's number as ref instead of the station's code
      if (/^[a-z]+\d+$/i.test(s.ref) && s.ref.toUpperCase() !== code) throw new Error(`${L.name}: stop ${i + 1} ${s.name} is ${s.ref} in OSM, ${code} here`);
      const id = SAME[code] || code.toLowerCase();
      if (!stations.has(id)) dot(SHORT[code] || name, p5(s.ll));
      const st = stations.get(id) || { name, ...(SHORT[code] ? { short: SHORT[code] } : {}), sys: L.sys, lines: [], ll: p5(s.ll) };
      if (st.name !== name) throw new Error(`${id}: two names, ${st.name} and ${name}`);
      if (!st.lines.includes(L.key)) st.lines.push(L.key);
      stations.set(id, st);
      used.push({ id, s });
    });
    if (!L.codes) continue;
    const proj = project(r.track, used.map((u) => u.s));
    proj.forEach((q, i) => { if (q.off > 400) throw new Error(`${L.name}: ${used[i].id} is ${Math.round(q.off)} m from the track`); });
    const edges = [];
    for (let i = 1; i < used.length; i += 1) {
      const c = cut(r.track, proj[i - 1], proj[i]);
      let m = 0;
      for (let j = 1; j < c.length; j += 1) m += dist(c[j - 1], c[j]);
      edges.push({ m: Math.round(m), c: simplify(c, 3).map(p5) });
    }
    lines.push({ key: L.key, sys: L.sys, stations: used.map((u) => u.id), edges });
  }
  return { stations, lines, info, drawn, dates: [...new Set(ext.relations.map((r) => r.osmBase.slice(0, 10)))].sort().join(' and ') };
}

/** The three generated files. */
function outputs({ stations, lines, info, drawn, dates }) {
  const graph = lines.map((l) => `    ${JSON.stringify(l)}`).join(',\n');
  const version = crypto.createHash('sha256').update(graph).update(JSON.stringify([...stations])).digest('hex').slice(0, 8);
  const src = `from ${EXTRACT} (OpenStreetMap, ${dates}) - do not edit.`;
  const hooks = `// GENERATED by tools/build-rail.mjs ${src}
// Rail graph for pb_hooks/lib/rail.js: each line's stations in order (the stations themselves
// are in site/js/stations.js) and the track between neighbours: edges[i] runs from stations[i]
// to stations[i + 1], m metres, c [lon, lat] points. Data © OpenStreetMap contributors (ODbL).
module.exports = {
  version: '${version}',
  lines: [
${graph},
  ],
};
`;
  const st = [...stations].map(([id, s]) => `  ${id}: ${JSON.stringify(s)},`).join('\n');
  const ln = Object.entries(info).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join('\n');
  const page = `// GENERATED by tools/build-rail.mjs ${src}
// The rail lines on the map, and the stations of BTS, MRT and ARL in line order. Data ©
// OpenStreetMap contributors (ODbL). Ids are the station codes in lower case: BTS E4 Asok → e4,
// MRT BL23 → bl23, ARL A8 → a8, Siam (both BTS lines) → cen; a station where one changes between
// two lines of a system has the first line's code (Tao Poon, BL10 and PP16 → bl10).

/** @typedef {import('./types.js').Station} Station */
/** @typedef {import('./types.js').RailLine} RailLine */

/** Changes with the graph; part of every rail route's key (site/js/legs.js). */
export const RAIL_VERSION = '${version}';

/** @type {Record<string, RailLine>} */
export const LINES = {
${ln}
};

/** @type {Record<string, Station>} */
export const STATIONS = {
${st}
};
`;
  const map = `{"type":"FeatureCollection","attribution":"Data © OpenStreetMap contributors, ODbL 1.0 (tools/build-rail.mjs, ${dates})","features":[
${drawn.map((f) => JSON.stringify(f)).join(',\n')}
]}
`;
  return { 'site/data/transit.json': map, 'site/js/stations.js': page, 'pb_hooks/lib/rail-graph.js': hooks };
}

async function fetchOverpass() {
  const res = await fetch(OVERPASS, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(QUERY)}` });
  if (!res.ok) throw new Error(`Overpass: HTTP ${res.status} (busy? try again in a minute)`);
  return res.json();
}

const extractFile = path.join(root, EXTRACT);
const imp = args.indexOf('--import');
if (imp >= 0 || args.includes('--fetch')) {
  const raw = imp >= 0 ? JSON.parse(fs.readFileSync(args[imp + 1], 'utf8')) : await fetchOverpass();
  const old = fs.existsSync(extractFile) ? JSON.parse(fs.readFileSync(extractFile, 'utf8')) : null;
  fs.mkdirSync(path.dirname(extractFile), { recursive: true });
  fs.writeFileSync(extractFile, extractText(extractFrom(raw, old)));
  console.log(`wrote ${EXTRACT}`);
}
const built = build(JSON.parse(fs.readFileSync(extractFile, 'utf8')));
let stale = 0;
for (const [rel, text] of Object.entries(outputs(built))) {
  const file = path.join(root, rel);
  const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text;
  if (check) {
    if (!same) { stale += 1; console.error(`OUT OF DATE ${rel}: run npm run build:rail`); }
  } else {
    if (!same) fs.writeFileSync(file, text);
    console.log(`${same ? 'unchanged' : 'wrote'} ${rel} (${text.length} bytes)`);
  }
}
const n = built.lines.reduce((s, l) => s + l.edges.length, 0);
console.log(`rail: ${LINES.length} lines on the map; ${built.stations.size} stations, ${built.lines.length} lines, ${n} edges to ride${check && !stale ? '; generated files are up to date' : ''}`);
process.exit(stale ? 1 : 0);
