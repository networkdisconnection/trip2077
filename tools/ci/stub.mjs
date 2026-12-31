// Stands in for the services outside during the CI test (tools/ci/run.sh stack), so a test never
// asks them: OSRM's routes, Nominatim's place search and a GPS receiver. PocketBase is pointed here
// by tools/ci/compose.ci.yaml (ROUTES_URL, SEARCH_URL, GPS_URL). /stats tells the test how it was
// asked: the shortest gap between two route requests and the User-Agents, which is what those
// services' usage policies are about.
import http from 'node:http';

const TOKEN = process.env.POS_TOKEN || '';
const HERE = { lat: 13.7372, lon: 100.5604 };
/** @type {number[]} */
const routeTimes = [];
/** @type {Set<string>} */
const agents = new Set();

/** @param {number[]} a @param {number[]} b */
function metres(a, b) {
  const x = (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot(x, b[1] - a[1]) * 111320;
}

/** @param {http.ServerResponse} res @param {number} status @param {unknown} body */
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body)); };

http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://stub');
  if (url.pathname === '/stats') {
    const gaps = routeTimes.slice(1).map((t, i) => t - routeTimes[i]);
    json(res, 200, { routes: routeTimes.length, minGapMs: gaps.length ? Math.min(...gaps) : null, agents: [...agents] });
    return;
  }
  if (url.pathname === '/pos') {
    if (!TOKEN || req.headers.authorization !== `Bearer ${TOKEN}`) { json(res, 401, {}); return; }
    const tst = Math.floor(Date.now() / 1000) - 25;
    json(res, 200, { ...HERE, acc: 15, tst, track: [[100.5528, 13.7409], [100.5566, 13.7391], [HERE.lon, HERE.lat]] });
    return;
  }
  agents.add(String(req.headers['user-agent']));
  const route = /^\/routed-(foot|car)\/route\/v1\/driving\/([\d.]+),([\d.]+);([\d.]+),([\d.]+)$/.exec(url.pathname);
  if (route) {
    routeTimes.push(Date.now());
    const a = [Number(route[2]), Number(route[3])];
    const b = [Number(route[4]), Number(route[5])];
    // a road with one corner: longer than the straight line, like a real one
    const coordinates = [a, [a[0], (a[1] + b[1]) / 2], [b[0], (a[1] + b[1]) / 2], b];
    const distance = coordinates.slice(1).reduce((sum, p, i) => sum + metres(coordinates[i], p), 0);
    json(res, 200, { code: 'Ok', routes: [{ distance, duration: distance / (route[1] === 'foot' ? 1.25 : 9), geometry: { type: 'LineString', coordinates } }] });
    return;
  }
  if (url.pathname === '/search') {
    const q = url.searchParams.get('q') || '';
    json(res, 200, q === 'nothing here' ? [] : [{ name: q, display_name: `${q}, Test Road, Bangkok, 10110, Thailand`, lat: '13.7378', lon: '100.5605' }]);
    return;
  }
  json(res, 404, {});
}).listen(8098, '0.0.0.0');
