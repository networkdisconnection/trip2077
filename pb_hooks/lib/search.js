/// <reference path="../../types/pocketbase-0.43.3.d.ts" />
// Place search for the route planner (search.pb.js, editors only; since 2026-12-10). PocketBase
// asks OpenStreetMap's Nominatim (nominatim.openstreetmap.org) over its own egress network and
// keeps to that service's usage policy: at most one request per second for this whole server,
// an application User-Agent, a search only when the editor presses 搜尋 (no search-as-you-type),
// and the answers kept for a while so the same search is not sent again. Only the words go
// out, with the page's language: never a position (the search leans towards Bangkok and Pattaya
// by a fixed box, not by where the phone is). Nothing is written to disk; the answers stay in
// this process's memory (gone on a restart). The places' data is OpenStreetMap's (ODbL): the
// map already credits OpenStreetMap, and the planner names Nominatim.

// another Nominatim can stand in: SEARCH_URL in .env
const NOMINATIM = $os.getenv('SEARCH_URL') || 'https://nominatim.openstreetmap.org/search';
const UA = 'trip2077/3.0'; // the routes' User-Agent (lib/routes.js): no contact details
const GAP_MS = 1100; // Nominatim: at most 1 request per second
const WAIT_MAX_MS = 5000; // a longer queue than this: refused at once (搜尋太頻繁) instead of waiting
const KEEP_MS = 6 * 3600000; // an answer is reused this long
const KEEP_MAX = 40; // answers kept at most (the oldest go first)
const LIMIT = 8; // places per answer
const Q_MAX = 100; // characters of a search
// Bangkok to Pattaya (left, top, right, bottom): places in it come first, the rest of Thailand
// still counts (bounded=0); outside Thailand nothing (countrycodes)
const VIEWBOX = '100.25,14.10,101.10,12.60';
const CACHE = 'trip2077.search.cache';

/**
 * A search as it is sent and kept: spaces folded, at most Q_MAX characters.
 * @param {unknown} v
 */
function clean(v) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, Q_MAX) : '';
}

/**
 * Wait for this server's next free request slot to Nominatim. False, without waiting, when the
 * queue is already longer than WAIT_MAX_MS (no slot taken then).
 */
function waitSlot() {
  let slot = 0;
  let ok = true;
  $app.store().setFunc('trip2077.nominatim.next', (old) => {
    const now = Date.now();
    slot = typeof old === 'number' && old > now ? old : now;
    if (slot - now > WAIT_MAX_MS) { ok = false; return old; }
    return slot + GAP_MS;
  });
  if (!ok) return false;
  const d = slot - Date.now();
  if (d > 0) sleep(d);
  return true;
}

/** @param {number} x */
const round6 = (x) => Math.round(x * 1e6) / 1e6;

/**
 * Nominatim's answer (format jsonv2) reduced to what the planner shows: a name, a short line
 * of where it is (the address without the name, the postcode and the country) and the position.
 * @param {unknown} j
 * @returns {{ name: string, sub: string, ll: [number, number] }[]}
 */
function shape(j) {
  /** @type {{ name: string, sub: string, ll: [number, number] }[]} */
  const out = [];
  for (const r of Array.isArray(j) ? j : []) {
    if (typeof r !== 'object' || r === null) continue;
    const o = /** @type {Record<string, unknown>} */ (r);
    const lat = Number(o.lat);
    const lon = Number(o.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const parts = (typeof o.display_name === 'string' ? o.display_name : '').split(',').map((s) => s.trim()).filter(Boolean);
    const name = (typeof o.name === 'string' && o.name.trim()) || parts[0] || '';
    if (!name) continue;
    const rest = parts.slice(0, -1).filter((s) => s !== name && !/^\d{5}$/.test(s));
    out.push({ name: name.slice(0, 120), sub: rest.slice(0, 3).join(', ').slice(0, 160), ll: [round6(lon), round6(lat)] });
  }
  return out;
}

/**
 * The kept answers: { key: [when, JSON of the items] }, as one JSON string in the app store.
 * @returns {Record<string, [number, string]>}
 */
function kept() {
  const raw = $app.store().get(CACHE);
  if (typeof raw !== 'string') return {};
  try {
    const v = JSON.parse(raw);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/**
 * Keep an answer; drop the expired ones and, past KEEP_MAX, the oldest.
 * @param {string} key
 * @param {string} items  JSON
 */
function keep(key, items) {
  const now = Date.now();
  const all = kept();
  all[key] = [now, items];
  const live = Object.entries(all).filter(([, v]) => Array.isArray(v) && now - v[0] < KEEP_MS).sort((a, b) => b[1][0] - a[1][0]).slice(0, KEEP_MAX);
  $app.store().set(CACHE, JSON.stringify(Object.fromEntries(live)));
}

/**
 * POST /api/trip/search, body { q, lang }: { ok: true, items: [{ name, sub, ll }] }, or
 * { ok: false, reason } when Nominatim could not answer. lang: 'th' for the Thai page (names in
 * Thai, else English), anything else for Chinese (Traditional, else any Chinese, else English).
 * @param {core.RequestEvent} e
 */
function search(e) {
  const body = /** @type {Record<string, unknown>} */ (e.requestInfo().body || {});
  const q = clean(body.q);
  if (q.length < 2) throw new BadRequestError('搜尋字至少要 2 個字');
  const lang = body.lang === 'th' ? 'th' : 'zh';
  const key = `${lang}|${q.toLowerCase()}`;
  const hit = kept()[key];
  if (Array.isArray(hit) && Date.now() - hit[0] < KEEP_MS) return e.json(200, { ok: true, items: JSON.parse(hit[1]) });
  /** @type {[string, string][]} */
  const params = [['q', q], ['format', 'jsonv2'], ['limit', String(LIMIT)], ['countrycodes', 'th'], ['viewbox', VIEWBOX], ['bounded', '0'],
    ['accept-language', lang === 'th' ? 'th,en' : 'zh-TW,zh,en']];
  if (!waitSlot()) return e.json(200, { ok: false, reason: '搜尋太頻繁，請稍後再試' });
  /** @type {{ name: string, sub: string, ll: [number, number] }[]} */
  let items;
  try {
    const res = $http.send({
      url: `${NOMINATIM}?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`,
      method: 'GET',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      timeout: 10,
    });
    if (res.statusCode !== 200) {
      // never the search itself in the log: the words stay in the request body
      $app.logger().warn('trip-search: Nominatim answered', 'status', res.statusCode);
      return e.json(200, { ok: false, reason: res.statusCode === 429 ? '搜尋太頻繁，請稍後再試' : '搜尋服務暫時連不到，稍後再試' });
    }
    items = shape(JSON.parse(toString(res.body)));
  } catch {
    $app.logger().warn('trip-search: Nominatim could not be reached');
    return e.json(200, { ok: false, reason: '搜尋服務暫時連不到，稍後再試' });
  }
  keep(key, JSON.stringify(items));
  return e.json(200, { ok: true, items });
}

module.exports = { NOMINATIM, VIEWBOX, clean, shape, search };
