/// <reference path="../../types/pocketbase-0.43.3.d.ts" />
// Position for the map (route in gps.pb.js). PocketBase asks the GPS receiver's GET /pos over
// the internal gps-link network with POS_TOKEN (from .env) and passes on only what the map
// needs. Nothing is written to disk; PocketBase logs the request path, never the answer.

const STALE_S = 330; // the OBS overlay's threshold: older than this, the position is shown grey

/**
 * @param {unknown} v
 * @returns {number | null}
 */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * The receiver's /pos answer, reduced to what the map shows.
 * @param {unknown} d
 * @param {number} now  seconds since the epoch (this server's clock)
 */
function shape(d, now) {
  if (typeof d !== 'object' || d === null || Array.isArray(d)) return { fix: false, reason: 'bad answer' };
  const o = /** @type {Record<string, unknown>} */ (d);
  const lat = num(o.lat);
  const lon = num(o.lon);
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return { fix: false, reason: 'no fix yet' };
  const tst = num(o.tst);
  /** @type {[number, number][]} */
  const track = [];
  for (const p of Array.isArray(o.track) ? o.track : []) {
    if (!Array.isArray(p)) continue;
    const x = num(p[0]);
    const y = num(p[1]);
    if (x !== null && y !== null && Math.abs(x) <= 180 && Math.abs(y) <= 90) track.push([x, y]);
  }
  const age = tst === null ? null : Math.max(0, Math.round(now - tst));
  return { fix: true, lat, lon, acc: num(o.acc), age, stale: age === null || age > STALE_S, track };
}

/** @param {core.RequestEvent} e */
function handle(e) {
  const token = $os.getenv('POS_TOKEN');
  const url = $os.getenv('GPS_URL') || 'http://gps:8098/pos';
  /** @type {Record<string, unknown>} */
  let out;
  if (!token) {
    out = { fix: false, reason: 'not configured' };
  } else {
    try {
      const res = $http.send({ url, method: 'GET', headers: { Authorization: `Bearer ${token}` }, timeout: 5 });
      out = res.statusCode === 200 ? shape(res.json, Date.now() / 1000) : { fix: false, reason: `receiver answered ${res.statusCode}` };
    } catch {
      out = { fix: false, reason: 'receiver unreachable' };
    }
  }
  e.json(200, out);
}

module.exports = { STALE_S, shape, handle };
