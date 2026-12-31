// Route planner on the map (README 路線), logged-in editors only: account.js loads this
// module after log-in and removes it on log-out; on the public URL too since 2026-12-10 (its
// log-in is behind Cloudflare Turnstile).
// - Search: the trip's own places first (matched here, nothing sent), then OpenStreetMap's
//   Nominatim through PocketBase (/api/trip/search: the words in the body, never in a URL;
//   only when 搜尋 is pressed). A found place can be the start or the end.
// - Start: where the phone is (gps.js: its own geolocation on HTTPS, else OwnTracks), a place
//   of the trip or a found place; end: a place of the trip or a found place; and a mode.
// - Between two places of the trip PocketBase answers by place id (GET /api/trip/route, no
//   coordinates in the URL; kept like the trip's legs). With any other end the positions go in
//   the body (POST, computed and not kept): a route from where the phone is sends that position
//   through PocketBase to FOSSGIS, only when 算路線 is pressed (the owner's choice on
//   2026-12-10). Google Maps' 導航 button finds the phone's position on the phone itself.
// - The selects list the trip's places in the order of the itinerary (the owner's wish,
//   2026-12-19): the stays first, during the trip today's places next, then day by day.
// - The panel and the map's legend share the map's left side: one at a time (2026-12-19).
import { $opt, extLink, fill, h } from './dom.js';
import { mapNav } from './mapview.js';
import { ApiError, planRoute, planRouteAt, searchPlaces } from './api.js';
import { UI, svgIcon } from './icons.js';
import { gmapsDir, placePoint } from './legs.js';
import { LINES, STATIONS } from './stations.js';
import { routeText } from './routes.js';
import { SEP, TH, dayLabel, quote, tr } from './i18n.js';
import { ago, locateNow } from './gps.js';
import { tripDayNow } from './data.js';
import { pad2 } from './util.js';

/**
 * The server's reasons (site/js/legs.js planLeg, run by PocketBase; pb_hooks/lib/routes.js and
 * search.js) in the page's language.
 * @param {string} s
 */
function reasonText(s) {
  /** @type {RegExpExecArray | null} */
  let m;
  if (s === '這種交通方式沒有路線可以算') return tr('這種交通方式沒有路線可以算');
  if (s === '起點或終點沒有座標') return tr('起點或終點沒有座標');
  if (s === '起點和終點太近，不用算路線') return tr('起點和終點太近，不用算路線');
  if (s === '起點不在泰國') return tr('起點不在泰國：路線規劃只算泰國境內的路線');
  if (s === '終點不在泰國') return tr('終點不在泰國：路線規劃只算泰國境內的路線');
  if (s === '算不出路線') return tr('算不出路線');
  if ((m = /^起點或終點 3 公里內沒有 (\S+) 車站$/.exec(s))) return tr('起點或終點 3 公里內沒有 {m} 車站', { m: m[1] });
  if ((m = /^兩地最近的 (\S+) 車站都是 (.+)，走路比較快$/.exec(s))) return tr('兩地最近的 {m} 車站都是 {st}，走路比較快', { m: m[1], st: m[2] });
  // from PocketBase (pb_hooks/lib/routes.js, search.js): the service had no answer
  if (s === '路線服務找不到這段路線') return tr('路線服務找不到這段路線');
  if (s === '路線服務暫時連不到，稍後再試') return tr('路線服務暫時連不到，稍後再試');
  if (s === '路線服務正在忙，請稍後再試') return tr('路線服務正在忙，請稍後再試');
  if (s === '搜尋服務暫時連不到，稍後再試') return tr('搜尋服務暫時連不到，稍後再試');
  if (s === '搜尋太頻繁，請稍後再試') return tr('搜尋太頻繁，請稍後再試');
  return s;
}

/** @typedef {import('./types.js').Model} Model */
/** @typedef {import('./types.js').Place} Place */
/** @typedef {import('./types.js').Mode} Mode */
/** @typedef {import('./types.js').LngLat} LngLat */
/** @typedef {import('./types.js').RoutePart} RoutePart */
/** @typedef {import('./types.js').Found} Found */
/** @typedef {import('./types.js').Here} Here */
/** @typedef {import('./types.js').PlanAnswer} PlanAnswer */
/** @typedef {import('maplibre-gl').Map} MLMap */
/** @typedef {import('maplibre-gl').Marker} MLMarker */
/** @typedef {import('maplibre-gl').GeoJSONSource} GeoJSONSource */
/** @typedef {import('maplibre-gl').IControl} IControl */
/** @typedef {'from' | 'to'} End */
/** @typedef {{ label: string, opts: [string, string][] }} Group  a select's group: [value, text] */

const CSS_ID = 'planCss';
const HERE = '@here';
const FOUND = 'f:'; // a found place in the selects: f:<n>
// a place of the trip in the selects: p<group>:<place id>, the group being h (the stays),
// t (today), the day's number or x (on no day); a place can be in several groups
const PLACE = /^p[a-z0-9]+:(.+)$/;
const KEEP_FOUND = 6; // found places kept in the selects, newest first
const MINE_MAX = 6; // places of the trip listed for a search
/** @type {[Mode, string][]} */
const MODES = [['WALK', tr('步行')], ['GRAB', tr('開車（Grab、計程車）')], ['BTS', 'BTS'], ['MRT', 'MRT'], ['ARL', tr('ARL 機場快線')]];
const LAYERS = ['plan-glow', 'plan-line', 'plan-walk'];

const S = {
  running: false,
  /** @type {Model | null} */
  D: null,
  /** @type {MLMap | null} */
  map: null,
  /** @type {IControl | null} */
  ctrl: null,
  /** @type {HTMLElement | null} */
  panel: null,
  /** @type {HTMLSelectElement | null} */
  from: null,
  /** @type {HTMLSelectElement | null} */
  to: null,
  /** bumped on every route request, so a late answer for an old choice is dropped */
  seq: 0,
  /** bumped on every search, likewise */
  findSeq: 0,
  /** @type {(Found & { n: number })[]} found places picked as a start or an end, newest first */
  found: [],
  nextFound: 0,
  /** @type {Record<End, MLMarker | null>} the found places picked, on the map */
  pins: { from: null, to: null },
  /** @type {IntersectionObserver | null} */
  io: null,
  /** the legend was open when the panel opened: it comes back when the panel closes */
  legendBack: false,
  /** @type {HTMLElement | null} the legend the listener below is on */
  legend: null,
};

/** css/plan.css, once. */
function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'css/plan.css', id: CSS_ID }));
}

/**
 * A place of the trip as the selects show it: after its tag (the number of its marker on that
 * day's map, H for a stay, 備選 for an alternative), its name and Chinese name.
 * @param {Place} p
 * @param {string} tag
 */
function placeText(p, tag) {
  const name = p.zh && !p.name.includes(p.zh) ? `${p.name}${SEP}${p.zh}` : p.name;
  return tag ? `${tag} ${name}` : name;
}

/**
 * The trip's places for the selects, in the order of the itinerary (the owner's wish,
 * 2026-12-19): the stays first; during the trip today's places next; then each day's places in
 * the order of its timeline, numbered like that day's map markers, its alternatives (備選) last;
 * places on no day at the end. A place is listed on every day it is on; the stays only at the
 * top. Only places with a map position.
 * @param {Model} D
 * @param {number} today  the trip's day now (data.js tripDayNow), 0 outside the trip
 * @returns {Group[]}
 */
function placeGroups(D, today) {
  /** @param {string} id */
  const onMap = (id) => !!placePoint(D.places, id);
  /** @type {string[]} */
  const stays = [];
  const listed = new Set();
  /** @type {Group[]} */
  const days = [];
  /** @type {Group | null} */
  let now = null;
  for (const day of D.days) {
    const nums = new Map(day.pins.map((x) => [x.id, x.label]));
    /** @type {[string, string][]} place id, text */
    const list = [];
    const seen = new Set();
    /** @param {string | undefined} id */
    const add = (id) => {
      const p = id ? D.places[id] : undefined;
      if (!p || seen.has(p.id) || !onMap(p.id)) return;
      seen.add(p.id);
      listed.add(p.id);
      if (p.cat === 'stay') { if (!stays.includes(p.id)) stays.push(p.id); return; }
      list.push([p.id, placeText(p, nums.get(p.pin) || '')]);
    };
    // the timeline's order, the way data.js numbers the day's markers
    for (const it of day.items) {
      if (it.k === 'move') { add(it.from); add(it.to); } else if (it.k !== 'alert') add(it.p);
    }
    for (const p of Object.values(D.places)) {
      if (!p.refDays?.includes(day.n) || seen.has(p.id) || !onMap(p.id)) continue;
      seen.add(p.id);
      listed.add(p.id);
      list.push([p.id, placeText(p, tr('備選'))]);
    }
    if (!list.length) continue;
    const label = [`DAY ${pad2(day.n)}`, dayLabel(new Date(`${day.date}T00:00:00Z`)), day.tab].join(SEP);
    days.push({ label, opts: list.map(([id, t]) => [`p${day.n}:${id}`, t]) });
    if (day.n === today) now = { label: `${tr('今天')}${SEP}${label}`, opts: list.map(([id, t]) => [`pt:${id}`, t]) };
  }
  for (const id of D.stays) if (!stays.includes(id) && D.places[id] && onMap(id)) stays.push(id);
  const rest = Object.values(D.places).filter((p) => !listed.has(p.id) && !stays.includes(p.id) && onMap(p.id));
  /** @type {Group[]} */
  const out = [];
  if (stays.length) out.push({ label: tr('住宿'), opts: stays.map((id) => [`ph:${id}`, placeText(D.places[id], 'H')]) });
  if (now) out.push(now);
  out.push(...days);
  if (rest.length) {
    /** @type {[string, string][]} */
    const opts = rest.map((p) => [`px:${p.id}`, placeText(p, '')]);
    out.push({ label: tr('其他地點'), opts: opts.sort((a, b) => a[1].localeCompare(b[1], 'zh-Hant')) });
  }
  return out;
}

/**
 * The place of the trip a select's value stands for, or null (where the phone is, a found
 * place, nothing).
 * @param {string} v
 */
const placeIdOf = (v) => PLACE.exec(v)?.[1] ?? null;

/** @param {string} s */
const norm = (s) => s.normalize('NFKC').toLowerCase();

/**
 * The trip's own places that match a search: name, description, area, Google Maps text; in the
 * order of the selects (placeGroups: the stays, today, then day by day).
 * @param {Model} D
 * @param {string} q
 * @returns {{ id: string, label: string, sub: string }[]}
 */
function matchPlaces(D, q) {
  const n = norm(q);
  /** @type {Map<string, number>} place id → where it first comes in the selects */
  const at = new Map();
  for (const g of placeGroups(D, tripDayNow(D))) {
    for (const [v] of g.opts) {
      const id = placeIdOf(v);
      if (id && !at.has(id)) at.set(id, at.size);
    }
  }
  /** @type {{ id: string, label: string, sub: string }[]} */
  const out = [];
  for (const [id, p] of Object.entries(D.places)) {
    if (!placePoint(D.places, id)) continue;
    if (!norm([p.name, p.zh, p.area, p.q].filter(Boolean).join(' ')).includes(n)) continue;
    out.push({ id, label: p.zh && !p.name.includes(p.zh) ? `${p.name}${SEP}${p.zh}` : p.name, sub: p.area || '' });
  }
  const order = (/** @type {string} */ id) => at.get(id) ?? at.size;
  return out.sort((a, b) => order(a.id) - order(b.id) || a.label.localeCompare(b.label, 'zh-Hant')).slice(0, MINE_MAX);
}

/**
 * @param {string} label
 * @param {HTMLElement} el
 */
const field = (label, el) => h('label', { class: 'plan-f' }, h('span', null, label), el);

/**
 * A select's options: where the phone is (the start) or the empty choice (the end), the found
 * places picked so far, the places of the trip (placeGroups).
 * @param {End} end
 */
function options(end) {
  const D = S.D;
  return [
    end === 'from' ? h('option', { value: HERE }, tr('目前位置')) : h('option', { value: '' }, tr('（選終點）')),
    S.found.length ? h('optgroup', { label: tr('搜尋結果') }, S.found.map((f) => h('option', { value: `${FOUND}${f.n}` }, f.name))) : null,
    D ? placeGroups(D, tripDayNow(D)).map((g) => h('optgroup', { label: g.label }, g.opts.map(([v, l]) => h('option', { value: v }, l)))) : null,
  ];
}

/**
 * Fill a select again (a found place was added), keeping its choice.
 * @param {HTMLSelectElement} sel
 * @param {End} end
 */
function refill(sel, end) {
  const v = sel.value;
  fill(sel, ...options(end));
  sel.value = v;
  if (sel.value !== v) sel.value = end === 'from' ? HERE : '';
}

/**
 * Where a select's choice is: a found place or a place of the trip; null for where the phone is
 * or nothing. arg: what the planner sends (the place id, or "@lng,lat" for a found place).
 * @param {string} v
 * @returns {{ arg: string, ll: LngLat, name: string, found: boolean } | null}
 */
function endOf(v) {
  if (v.startsWith(FOUND)) {
    const f = S.found.find((x) => `${FOUND}${x.n}` === v);
    return f ? { arg: at(f.ll), ll: f.ll, name: f.name, found: true } : null;
  }
  const id = placeIdOf(v);
  const p = id && S.D ? placePoint(S.D.places, id) : null;
  return id && p ? { arg: id, ll: p.ll, name: p.name, found: false } : null;
}

/**
 * A position as the planner sends it (the body of POST /api/trip/route).
 * @param {LngLat} ll
 */
const at = (ll) => `@${ll[0].toFixed(6)},${ll[1].toFixed(6)}`;

/** Space for the panel when framing the map: above it on phones, right of it on wider screens. @param {MLMap} map */
function padding(map) {
  const c = map.getContainer();
  const narrow = (c.clientWidth || 0) < 560;
  const box = S.panel?.getBoundingClientRect();
  const w = c.clientWidth || 375;
  const ht = c.clientHeight || 400;
  const p = narrow
    ? { top: 50, bottom: Math.round(Math.min((box?.height || 200) + 20, ht * 0.6)), left: 24, right: 60 }
    : { top: 80, bottom: 70, left: Math.round((box?.width || 340) + 40), right: 90 };
  // MapLibre cannot fit anything when the padding takes the whole map: keep a quarter free
  const kx = Math.min(1, (w * 0.75) / (p.left + p.right));
  const ky = Math.min(1, (ht * 0.75) / (p.top + p.bottom));
  return { top: Math.floor(p.top * ky), bottom: Math.floor(p.bottom * ky), left: Math.floor(p.left * kx), right: Math.floor(p.right * kx) };
}

/** @param {MLMap} map */
function ensureLayers(map) {
  if (map.getSource('plan')) return;
  const css = getComputedStyle(document.documentElement);
  const text = css.getPropertyValue('--text').trim() || '#E8E8E8';
  map.addSource('plan', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'plan-glow', type: 'line', source: 'plan', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 16, 'line-blur': 8, 'line-opacity': 0.45 } });
  map.addLayer({ id: 'plan-line', type: 'line', source: 'plan', filter: ['!=', ['get', 'k'], 'walk'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5 } });
  map.addLayer({ id: 'plan-walk', type: 'line', source: 'plan', filter: ['==', ['get', 'k'], 'walk'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': text, 'line-width': 3.6, 'line-dasharray': [0.2, 2] } });
}

/**
 * Draw the planned route (or nothing) and frame it.
 * @param {RoutePart[]} parts
 */
async function drawRoute(parts) {
  const nav = mapNav();
  if (!nav) return;
  try { await nav.init(); } catch { return; }
  const { map, ml } = nav;
  if (!map || !ml || !S.running) return;
  S.map = map;
  ensureLayers(map);
  const css = getComputedStyle(document.documentElement);
  const yellow = css.getPropertyValue('--yellow').trim() || '#FCEE0A';
  const text = css.getPropertyValue('--text').trim() || '#E8E8E8';
  /** @type {import('geojson').Feature<import('geojson').LineString>[]} */
  const feats = [];
  for (const p of parts) {
    if (p.k === 'x') continue;
    feats.push({ type: 'Feature', properties: { k: p.k, color: p.k === 'rail' ? LINES[p.line]?.color || text : p.k === 'car' ? yellow : text }, geometry: { type: 'LineString', coordinates: p.c } });
  }
  /** @type {GeoJSONSource | undefined} */ (map.getSource('plan'))?.setData({ type: 'FeatureCollection', features: feats });
  const pts = feats.flatMap((f) => f.geometry.coordinates);
  if (pts.length < 2) return;
  const b = new ml.LngLatBounds([pts[0][0], pts[0][1]], [pts[0][0], pts[0][1]]);
  for (const p of pts) b.extend([p[0], p[1]]);
  map.fitBounds(b, { padding: padding(map), maxZoom: 16, essential: false });
}

/**
 * The found places picked as the start and the end, on the map (the trip's own places have
 * their markers already); with `fly`, the map goes to that end.
 * @param {End} [fly]
 */
async function syncPins(fly) {
  const nav = mapNav();
  if (!nav) return;
  try { await nav.init(); } catch { return; }
  const { map, ml } = nav;
  if (!map || !ml || !S.running) return;
  S.map = map;
  for (const end of /** @type {End[]} */ (['from', 'to'])) {
    const e = endOf((end === 'from' ? S.from : S.to)?.value || '');
    const old = S.pins[end];
    if (!e || !e.found) { old?.remove(); S.pins[end] = null; continue; }
    if (old && old.getElement().dataset.name === e.name) { old.setLngLat(e.ll); continue; }
    old?.remove();
    const el = h('div', { class: `plan-pin ${end}`, 'aria-hidden': 'true', 'data-name': e.name }, h('span', { class: 'plan-pin-d' }), h('span', { class: 'plan-pin-l' }, e.name));
    S.pins[end] = new ml.Marker({ element: el, anchor: 'center' }).setLngLat(e.ll).addTo(map);
  }
  const go = fly ? endOf((fly === 'from' ? S.from : S.to)?.value || '') : null;
  if (go) map.flyTo({ center: go.ll, zoom: Math.max(map.getZoom(), 15), padding: padding(map), essential: false });
}

/**
 * The text for where a route from here starts.
 * @param {Here} hh
 */
function hereText(hh) {
  if (hh.src === 'phone') return tr('起點：手機定位{acc}', { acc: hh.acc ? ` ±${Math.round(hh.acc)} m` : '' });
  if (!hh.stale) return tr('起點：OwnTracks 的即時位置');
  return tr('起點：OwnTracks {ago}的位置', { ago: ago(Number.isFinite(hh.age) ? Math.floor(hh.age / 60) : null) });
}

/** The panel: search, from, to, mode, then the answer. */
function buildPanel() {
  const D = S.D;
  if (!D) return h('div');
  const from = /** @type {HTMLSelectElement} */ (h('select', null, ...options('from')));
  const to = /** @type {HTMLSelectElement} */ (h('select', null, ...options('to')));
  from.value = HERE;
  to.value = '';
  S.from = from;
  S.to = to;
  const mode = /** @type {HTMLSelectElement} */ (h('select', null, MODES.map(([v, l]) => h('option', { value: v }, l))));
  mode.value = 'WALK';
  const q = /** @type {HTMLInputElement} */ (h('input', { type: 'search', class: 'plan-q', enterkeyhint: 'search', autocomplete: 'off', maxlength: '100', placeholder: tr('搜尋地點：店名、地標、地址'), 'aria-label': tr('搜尋地點') }));
  const find = h('button', { class: 'btn plan-find', type: 'button', title: tr('搜尋'), 'aria-label': tr('搜尋') }, svgIcon(UI.search));
  const hits = h('div', { class: 'plan-hits', role: 'status', 'aria-live': 'polite' });
  const out = h('div', { class: 'plan-out', role: 'status', 'aria-live': 'polite' });
  const go = h('button', { class: 'btn y', type: 'button' }, h('span', { class: 'cjk' }, tr('算路線')));
  const close = h('button', { class: 'plan-x', type: 'button', 'aria-label': tr('關閉路線規劃'), title: tr('關閉') }, '×');

  /**
   * @param {string[]} lines
   * @param {string | null} link  Google Maps directions
   * @param {string} [cls]
   */
  const show = (lines, link, cls = '') => fill(out,
    ...lines.map((t, i) => h('p', { class: i ? 'plan-sub' : cls }, t)),
    link ? extLink(link, { class: 'btn' }, svgIcon(UI.nav), ' ', h('span', { class: 'cjk' }, tr('導航')), ' ', svgIcon(UI.ext)) : null);

  /**
   * Take a search answer as the start or the end.
   * @param {End} end
   * @param {{ id: string } | Found} hit  a place of the trip, or a found place
   */
  const pick = (end, hit) => {
    const sel = end === 'from' ? from : to;
    if ('id' in hit) {
      // its first place in the list: the stays, today, then its first day
      const o = [...sel.options].find((x) => placeIdOf(x.value) === hit.id);
      if (o) sel.value = o.value;
    } else {
      let f = S.found.find((x) => x.name === hit.name && x.ll[0] === hit.ll[0] && x.ll[1] === hit.ll[1]);
      if (!f) {
        f = { ...hit, n: S.nextFound++ };
        S.found = [f, ...S.found].slice(0, KEEP_FOUND);
        refill(from, 'from');
        refill(to, 'to');
      }
      sel.value = `${FOUND}${f.n}`;
    }
    // the answers go away, so the route and the map have room again (the same search is quick
    // to run again: PocketBase keeps its answer)
    fill(hits);
    syncPins(end);
    if (end === 'to') go.focus({ preventScroll: true });
  };

  /**
   * One answer: its name and where it is, and the two ways to use it.
   * @param {string} name
   * @param {string} sub
   * @param {{ id: string } | Found} hit
   */
  const row = (name, sub, hit) => {
    const asFrom = h('button', { type: 'button', class: 'plan-use', 'aria-label': tr('設為起點：{name}', { name }) }, tr('起點'));
    const asTo = h('button', { type: 'button', class: 'plan-use y', 'aria-label': tr('設為終點：{name}', { name }) }, tr('終點'));
    asFrom.addEventListener('click', () => pick('from', hit));
    asTo.addEventListener('click', () => pick('to', hit));
    return h('li', { class: 'plan-hit' }, h('div', { class: 'plan-hit-t' }, h('span', { class: 'plan-hit-n' }, name), sub ? h('span', { class: 'plan-hit-s' }, sub) : null), asFrom, asTo);
  };

  /**
   * @param {{ id: string, label: string, sub: string }[]} mine
   * @param {Found[]} osm
   * @param {string} msg  a line after them ('' for none)
   */
  const showHits = (mine, osm, msg) => fill(hits,
    mine.length ? h('p', { class: 'plan-hits-h hud' }, tr('行程地點')) : null,
    mine.length ? h('ul', { 'aria-label': tr('行程地點') }, mine.map((m) => row(m.label, m.sub, { id: m.id }))) : null,
    osm.length ? h('p', { class: 'plan-hits-h hud' }, 'OPENSTREETMAP') : null,
    osm.length ? h('ul', { 'aria-label': 'OpenStreetMap' }, osm.map((f) => row(f.name, f.sub, f))) : null,
    msg ? h('p', { class: 'plan-hits-m' }, msg) : null);

  const search = async () => {
    const text = q.value.replace(/\s+/g, ' ').trim();
    const seq = ++S.findSeq;
    if (text.length < 2) { showHits([], [], tr('至少打 2 個字')); return; }
    const mine = matchPlaces(D, text);
    showHits(mine, [], tr('搜尋中…'));
    find.disabled = true;
    try {
      const r = await searchPlaces(text, TH ? 'th' : 'zh');
      if (seq !== S.findSeq || !S.running) return;
      if (!r.ok) { showHits(mine, [], reasonText(r.reason)); return; }
      showHits(mine, r.items, r.items.length ? '' : tr('OpenStreetMap 找不到{q}：試試英文或泰文的名稱', { q: quote(text) }));
    } catch (err) {
      if (seq !== S.findSeq) return;
      const msg = err instanceof ApiError ? (err.kind === 'auth' ? tr('登入已過期，請重新登入') : err.kind === 'network' ? err.message : tr('搜尋不了（{why}）', { why: err.message })) : tr('搜尋不了');
      showHits(mine, [], msg);
    } finally {
      if (seq === S.findSeq) find.disabled = false;
    }
  };

  const run = async () => {
    const seq = ++S.seq;
    const m = /** @type {Mode} */ (mode.value);
    const b = endOf(to.value);
    if (!b) { show([tr('先選終點。')], null, 'err'); return; }
    const link = gmapsDir(b.ll, m);
    const a = endOf(from.value);
    // one place can be in several groups (the stays, today, each of its days): compare places
    if (from.value === to.value || a?.arg === b.arg) { show([tr('起點和終點是同一個地方。')], null, 'err'); return; }
    go.disabled = true;
    try {
      /** @type {PlanAnswer} */
      let r;
      let note = '';
      if (from.value === HERE) {
        show([tr('定位中…')], null);
        const hh = await locateNow();
        if (seq !== S.seq || !S.running) return;
        if (!hh) { drawRoute([]); show([tr('沒有目前位置：手機定位和 OwnTracks 都沒有。可以直接開 Google Maps 導航。')], link, 'err'); return; }
        note = hereText(hh);
        show([tr('計算中…'), note], null);
        r = await planRouteAt(at(hh.ll), b.arg, m);
      } else if (!a) {
        show([tr('先選起點。')], null, 'err');
        return;
      } else if (!a.found && !b.found) {
        show([tr('計算中…')], null);
        r = await planRoute(a.arg, b.arg, m);
      } else {
        show([tr('計算中…')], null);
        r = await planRouteAt(a.arg, b.arg, m);
      }
      if (seq !== S.seq || !S.running) return;
      if (!r.ok) { drawRoute([]); show([reasonText(r.reason), note].filter(Boolean), link, 'err'); return; }
      const st = r.fromSt && r.toSt ? `${STATIONS[r.fromSt]?.name || r.fromSt} → ${STATIONS[r.toSt]?.name || r.toSt}${SEP}` : '';
      show([`${tr('參考')} ${st}${routeText(r.parts, D.map.rail)}${r.approx ? tr('（近似）') : ''}`, note].filter(Boolean), gmapsDir(r.b.ll, m));
      S.panel?.scrollTo({ top: S.panel.scrollHeight });
      await drawRoute(r.parts);
    } catch (err) {
      if (seq !== S.seq) return;
      const msg = err instanceof ApiError ? (err.kind === 'auth' ? tr('登入已過期，請重新登入') : err.kind === 'forbidden' ? tr('沒有使用路線規劃的權限') : err.kind === 'network' ? err.message : tr('算不出來（{why}）', { why: err.message })) : tr('算不出來');
      show([msg], link, 'err');
    } finally {
      if (seq === S.seq) go.disabled = false;
    }
  };

  find.addEventListener('click', () => { search(); });
  q.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing) return;
    ev.preventDefault();
    search();
  });
  from.addEventListener('change', () => { syncPins(from.value.startsWith(FOUND) ? 'from' : undefined); });
  to.addEventListener('change', () => { syncPins(to.value.startsWith(FOUND) ? 'to' : undefined); });
  go.addEventListener('click', () => { run(); });
  close.addEventListener('click', () => toggle(false));
  return h('section', { class: 'plan', 'aria-label': tr('路線規劃') },
    h('h3', { class: 'hud' }, `PLANNER // ${tr('路線規劃')}`, close),
    h('div', { class: 'plan-search', role: 'search' }, q, find),
    hits,
    field(tr('起點'), from), field(tr('終點'), to), field(tr('方式'), mode),
    h('div', { class: 'plan-acts' }, go),
    out,
    h('p', { class: 'plan-note' }, tr('路線是參考，即時班次和路況看 Google Maps。搜尋：先找行程地點，再問 OpenStreetMap 的 Nominatim（只送出搜尋的字）。')));
}

/** The route button says whether the panel is on screen. */
function syncButton() {
  $opt('.map-frame')?.querySelector('.plan-open')?.setAttribute('aria-expanded', String(!!S.panel && !S.panel.hidden));
}

/**
 * The legend goes away for the panel, and comes back when the panel closes.
 * @param {ReturnType<typeof mapNav>} nav
 */
function legendAway(nav) {
  if (!nav || nav.legendEl.hidden) return;
  S.legendBack = true;
  nav.toggleLegend(false);
}

/**
 * The legend was opened or closed (map.js toggleLegend, also when this module does it): opened
 * over the panel, the panel steps aside (hidden, its choices and route kept); closed, it comes
 * back.
 */
function onLegend() {
  const legend = S.legend;
  const panel = S.panel;
  if (!legend || !panel) return;
  if (!legend.hidden && !panel.hidden) {
    panel.hidden = true;
    S.legendBack = false;
  } else if (legend.hidden && panel.hidden) {
    panel.hidden = false;
  }
  syncButton();
}

/**
 * Show the panel (made the first time) or close it. It shares the map's left side with the
 * legend, one at a time (the owner's wish, 2026-12-19): see legendAway and onLegend.
 * @param {boolean} on
 */
function toggle(on) {
  const frame = $opt('.map-frame');
  if (!frame) return;
  const nav = mapNav();
  if (on && S.panel?.hidden) {
    S.panel.hidden = false;
    legendAway(nav);
  } else if (on && !S.panel) {
    S.panel = buildPanel();
    frame.append(S.panel);
    legendAway(nav);
    // a keyboard: straight to the search box; a touch screen: no keyboard popping up
    const first = matchMedia('(pointer: fine)').matches ? S.panel.querySelector('input') : S.panel.querySelector('select');
    first?.focus({ preventScroll: true });
  } else if (!on && S.panel) {
    S.panel.remove();
    S.panel = null;
    S.from = null;
    S.to = null;
    S.seq += 1;
    S.findSeq += 1;
    for (const end of /** @type {End[]} */ (['from', 'to'])) { S.pins[end]?.remove(); S.pins[end] = null; }
    if (S.map?.getSource('plan')) /** @type {GeoJSONSource | undefined} */ (S.map.getSource('plan'))?.setData({ type: 'FeatureCollection', features: [] });
    if (S.legendBack) {
      S.legendBack = false;
      nav?.toggleLegend(true);
    }
  }
  syncButton();
}

/**
 * Start: called by account.js once logged in. The button goes on the map when the map comes
 * on screen (on phones the map, and MapLibre, load only then).
 * @param {Model} D
 */
export function startPlan(D) {
  if (S.running) return;
  S.running = true;
  S.D = D;
  ensureCss();
  const frame = $opt('.map-frame');
  if (!frame) return;
  S.io = new IntersectionObserver((ents) => {
    if (!ents.some((e) => e.isIntersecting)) return;
    S.io?.disconnect();
    S.io = null;
    addButton();
  }, { rootMargin: '300px 0px' });
  S.io.observe(frame);
}

async function addButton() {
  const nav = mapNav();
  if (!nav) return;
  try { await nav.init(); } catch { return; }
  const map = nav.map;
  if (!map || !S.running || S.ctrl) return;
  S.map = map;
  const btn = h('button', { type: 'button', class: 'plan-open', title: tr('路線規劃'), 'aria-label': tr('路線規劃'), 'aria-expanded': 'false' }, svgIcon(UI.route));
  // closed or behind the legend: show it; on screen: close it
  btn.addEventListener('click', () => toggle(!S.panel || !!S.panel.hidden));
  const el = h('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group plan-ctrl' }, btn);
  /** @type {IControl} */
  const ctrl = { onAdd: () => el, onRemove: () => { el.remove(); } };
  map.addControl(ctrl, 'top-right');
  S.ctrl = ctrl;
  S.legend = nav.legendEl;
  S.legend.addEventListener('legendtoggle', onLegend);
}

/** Stop and remove everything: called by account.js on log-out. */
export function stopPlan() {
  S.running = false;
  S.io?.disconnect();
  S.io = null;
  toggle(false);
  S.legend?.removeEventListener('legendtoggle', onLegend);
  S.legend = null;
  const map = S.map;
  if (map) {
    for (const id of LAYERS) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource('plan')) map.removeSource('plan');
    if (S.ctrl) map.removeControl(S.ctrl);
  }
  S.ctrl = null;
  S.map = null;
  S.D = null;
  S.found = [];
}
