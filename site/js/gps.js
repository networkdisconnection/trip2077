// Where the phone is now, on the map (README GPS). Logged-in editors only: account.js
// loads this module after log-in and stops it on log-out, so visitors never see any of it. On
// the home network and, since 2026-12-10, on the public URL too (its log-in is behind
// Cloudflare Turnstile).
//
// Two sources, one marker:
// - OwnTracks through PocketBase (/api/trip/gps): the position and today's track, fetched every
//   15 s, only while the map is on screen and the tab is in front. Older than 330 s (the OBS
//   overlay's threshold) it turns grey with "n 分鐘前".
// - The phone's own geolocation (navigator.geolocation): browsers give it to secure pages only,
//   so the public URL (HTTPS) has it and the home network's plain http does not. Asked the first
//   time 定位 is pressed (or a route from here is asked for: plan.js locateNow), when the browser
//   asks the person; once allowed, it is followed while the map is on screen and the tab is in
//   front, and stopped otherwise.
// The marker shows the phone's own position while it is fresh (60 s), else OwnTracks'. The
// positions stay in memory: never in a URL, a log or localStorage; the planner sends one in a
// request body only for a route from here (plan.js). The map never follows by itself: the 定位
// button centres it once.
import { $opt, h } from './dom.js';
import { mapNav } from './mapview.js';
import { ApiError, fetchGps } from './api.js';
import { UI, svgIcon } from './icons.js';
import { SEP, tr } from './i18n.js';

/** @typedef {import('./types.js').GpsFix} GpsFix */
/** @typedef {import('./types.js').Here} Here */
/** @typedef {import('./types.js').LngLat} LngLat */
/** @typedef {import('maplibre-gl').Map} MLMap */
/** @typedef {import('maplibre-gl').Marker} MLMarker */
/** @typedef {import('maplibre-gl').GeoJSONSource} GeoJSONSource */
/** @typedef {import('maplibre-gl').IControl} IControl */

const EVERY = 15000; // OwnTracks' locatorInterval
const FRESH_S = 60; // the phone's own fix is shown (and used) while it is this new
const CSS_ID = 'gpsCss';
/** the browser's geolocation: GPS when it can, a fix up to 5 s old, give up on one after 20 s */
const GEO = { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 };

const S = {
  running: false,
  onScreen: false,
  /** @type {ReturnType<typeof setInterval> | 0} */
  timer: 0,
  /** @type {IntersectionObserver | null} */
  io: null,
  /** @type {GpsFix | null} OwnTracks */
  fix: null,
  /** when the last OwnTracks answer came, by performance.now(): ages the label between polls */
  fetchedAt: 0,
  /** whether this page may ask for the phone's own position at all (a secure page with the API) */
  phoneOk: false,
  /**
   * the phone's own position: 'ask' not allowed yet (定位 asks), 'on' allowed (followed while the
   * map is on screen), 'denied' refused (OwnTracks only; the browser's site settings undo it)
   * @type {'ask' | 'on' | 'denied'}
   */
  perm: 'ask',
  /** @type {number | null} watchPosition's id while following */
  watch: null,
  /** @type {{ ll: LngLat, acc: number | null, at: number } | null} the phone's latest fix (at: performance.now()) */
  phone: null,
  /** centre the map on the next position (定位 pressed while waiting for the phone) */
  centre: false,
  /** a note shown instead of the status until this time (performance.now()) */
  noteUntil: 0,
  note: '',
  /** @type {MLMap | null} */
  map: null,
  /** @type {MLMarker | null} */
  marker: null,
  /** @type {HTMLElement | null} */
  status: null,
  /** @type {HTMLButtonElement | null} */
  locate: null,
  /** @type {IControl | null} */
  ctrl: null,
};

/** Map colours from the page palette (style.css), as map.js does. */
function colours() {
  const css = getComputedStyle(document.documentElement);
  return { live: css.getPropertyValue('--cyan').trim() || '#00F0FF', old: css.getPropertyValue('--mute').trim() || '#7A8092' };
}

/** css/gps.css, once. */
function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'css/gps.css', id: CSS_ID }));
}

/**
 * A ring of `r` metres around a point (for the accuracy circle).
 * @param {LngLat} c
 * @param {number} r
 * @returns {LngLat[]}
 */
function ring(c, r) {
  const dLat = r / 111320;
  const dLng = r / (111320 * Math.cos((c[1] * Math.PI) / 180));
  /** @type {LngLat[]} */
  const out = [];
  for (let i = 0; i <= 48; i += 1) {
    const a = (i / 48) * 2 * Math.PI;
    out.push([c[0] + dLng * Math.cos(a), c[1] + dLat * Math.sin(a)]);
  }
  return out;
}

/** Seconds since OwnTracks' fix, counting the time since the last answer too. */
function ownAge() {
  const f = S.fix;
  if (!f || !f.fix || f.age === null) return null;
  return f.age + (performance.now() - S.fetchedAt) / 1000;
}

/**
 * "n 分鐘前" like the OBS overlay; hours or days once that number would get long.
 * @param {number | null} min
 */
export function ago(min) {
  if (min === null) return tr('時間不明');
  if (min < 60) return tr('{n} 分鐘前', { n: min });
  if (min < 48 * 60) return tr('{n} 小時前', { n: Math.floor(min / 60) });
  return tr('{n} 天前', { n: Math.floor(min / 1440) });
}

/**
 * Where the phone is now, as the map shows it: its own geolocation while that is fresh, else
 * OwnTracks' latest (possibly old: stale). Null: neither is known.
 * @returns {Here | null}
 */
export function here() {
  const p = S.phone;
  if (p) {
    const age = (performance.now() - p.at) / 1000;
    if (age <= FRESH_S) return { ll: p.ll, src: 'phone', acc: p.acc, age: Math.round(age), stale: false };
  }
  const f = S.fix;
  if (f && f.fix) {
    const age = ownAge();
    return { ll: [f.lon, f.lat], src: 'owntracks', acc: f.acc, age: age === null ? Infinity : Math.round(age), stale: f.stale || age === null || age > 330 };
  }
  return null;
}

/**
 * Where the phone is, for a route from here (plan.js, on 算路線): its own geolocation when this
 * page may ask for it (now, if it has no fresh one: the browser may ask the person), else
 * OwnTracks'. Null: neither is known.
 * @returns {Promise<Here | null>}
 */
export async function locateNow() {
  const now = here();
  if (now?.src === 'phone' || !S.running || !S.phoneOk) return now;
  /** @type {GeolocationPosition | null} */
  const pos = await new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(resolve, (err) => { phoneError(err); resolve(null); }, GEO);
  });
  if (pos && S.running) gotPhone(pos);
  return here();
}

/**
 * @param {string} text
 * @param {boolean} [off]  grey: no position, or an old one
 */
function say(text, off = false) {
  if (!S.status) return;
  const noted = performance.now() < S.noteUntil;
  S.status.textContent = noted ? S.note : text;
  S.status.classList.toggle('off', noted || off);
}

/**
 * A note in the status line for a few seconds (why the phone's position is not there).
 * @param {string} text
 */
function note(text) {
  S.note = `GPS // ${text}`;
  S.noteUntil = performance.now() + 8000;
  if (S.status) {
    S.status.textContent = S.note;
    S.status.classList.add('off');
  }
  setTimeout(() => { if (S.running) draw(); }, 8100);
}

/** Start: called by account.js once logged in. */
export function startGps() {
  if (S.running) return;
  S.running = true;
  ensureCss();
  S.phoneOk = window.isSecureContext && 'geolocation' in navigator;
  const frame = $opt('.map-frame');
  if (!frame) return;
  S.status = h('p', { class: 'gps-status hud' }, 'GPS // …');
  frame.append(S.status);
  S.io = new IntersectionObserver((ents) => {
    S.onScreen = ents.some((e) => e.isIntersecting);
    schedule();
  });
  S.io.observe(frame);
  document.addEventListener('visibilitychange', schedule);
  if (S.phoneOk) askedBefore();
}

/**
 * Whether the person allowed (or refused) this site the phone's position on an earlier visit:
 * allowed, it is followed from the start (no question asked); otherwise 定位 asks. Browsers
 * without the Permissions API just wait for 定位.
 */
async function askedBefore() {
  try {
    const st = await navigator.permissions.query({ name: 'geolocation' });
    /** @param {PermissionState} s */
    const take = (s) => {
      if (!S.running) return;
      S.perm = s === 'granted' ? 'on' : s === 'denied' ? 'denied' : S.perm === 'on' && S.phone ? 'on' : 'ask';
      schedule();
      draw();
    };
    take(st.state);
    st.addEventListener('change', () => take(st.state));
  } catch { /* no Permissions API: 定位 asks */ }
}

/** Stop and remove everything: called by account.js on log-out. */
export function stopGps() {
  S.running = false;
  schedule();
  S.io?.disconnect();
  S.io = null;
  document.removeEventListener('visibilitychange', schedule);
  S.marker?.remove();
  S.marker = null;
  const map = S.map;
  if (map) {
    for (const id of ['gps-track-line', 'gps-track-glow', 'gps-acc-line', 'gps-acc-fill']) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of ['gps-track', 'gps-acc']) if (map.getSource(id)) map.removeSource(id);
    if (S.ctrl) map.removeControl(S.ctrl);
  }
  S.ctrl = null;
  S.locate = null;
  S.status?.remove();
  S.status = null;
  S.fix = null;
  S.phone = null;
  S.centre = false;
}

/**
 * Poll OwnTracks and follow the phone only while running, with the map on screen and the tab
 * in front (the phone's own position only once it is allowed).
 */
function schedule() {
  const want = S.running && S.onScreen && document.visibilityState === 'visible';
  if (want && !S.timer) {
    poll();
    S.timer = setInterval(poll, EVERY);
  } else if (!want && S.timer) {
    clearInterval(S.timer);
    S.timer = 0;
  }
  const follow = want && S.phoneOk && S.perm === 'on';
  if (follow && S.watch === null) {
    S.watch = navigator.geolocation.watchPosition((pos) => { if (S.running) gotPhone(pos); }, phoneError, GEO);
  } else if (!follow && S.watch !== null) {
    navigator.geolocation.clearWatch(S.watch);
    S.watch = null;
  }
}

/** @param {GeolocationPosition} pos */
function gotPhone(pos) {
  const c = pos.coords;
  if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) return;
  S.phone = { ll: [c.longitude, c.latitude], acc: Number.isFinite(c.accuracy) ? c.accuracy : null, at: performance.now() };
  if (S.perm !== 'on') {
    S.perm = 'on';
    schedule();
  }
  draw();
}

/**
 * The phone's own position did not come. Refused: follow it no more (the browser's site
 * settings can allow it again; 定位 then asks again). After 定位 the map still centres, on
 * OwnTracks' position when there is one.
 * @param {GeolocationPositionError} err
 */
function phoneError(err) {
  if (!S.running) return;
  const asked = S.centre;
  S.centre = false;
  if (err.code === err.PERMISSION_DENIED) {
    S.perm = 'denied';
    schedule();
    if (asked) note(tr('沒有允許手機定位：到瀏覽器的網站設定打開；先用 OwnTracks 的位置'));
  } else if (asked) {
    note(tr('手機定位不到（{why}）', { why: err.code === err.TIMEOUT ? tr('逾時') : tr('沒有訊號') }));
  }
  draw();
  if (asked) centre();
}

async function poll() {
  try {
    const fix = await fetchGps();
    if (!S.running) return;
    S.fix = fix;
    S.fetchedAt = performance.now();
  } catch (err) {
    if (!S.running) return;
    S.fix = { fix: false, reason: err instanceof ApiError && (err.kind === 'auth' || err.kind === 'forbidden') ? err.kind : 'unreachable' };
  }
  await draw();
}

/** @param {MLMap} map */
function ensureLayers(map) {
  if (map.getSource('gps-track')) return;
  const { live } = colours();
  map.addSource('gps-acc', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('gps-track', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'gps-acc-fill', type: 'fill', source: 'gps-acc', paint: { 'fill-color': live, 'fill-opacity': 0.12 } });
  map.addLayer({ id: 'gps-acc-line', type: 'line', source: 'gps-acc', paint: { 'line-color': live, 'line-opacity': 0.5, 'line-width': 1 } });
  map.addLayer({ id: 'gps-track-glow', type: 'line', source: 'gps-track', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': live, 'line-width': 7, 'line-blur': 5, 'line-opacity': 0.3 } });
  map.addLayer({ id: 'gps-track-line', type: 'line', source: 'gps-track', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': live, 'line-width': 2, 'line-opacity': 0.85 } });
}

/** Centre the map on where the phone is, once. */
function centre() {
  const now = here();
  const map = S.map;
  if (now && map) map.flyTo({ center: now.ll, zoom: Math.max(map.getZoom(), 15), essential: false });
}

/** @param {MLMap} map */
function ensureControl(map) {
  if (S.ctrl) return;
  const btn = h('button', { type: 'button', class: 'gps-locate', title: tr('定位到目前位置'), 'aria-label': tr('定位到目前位置'), disabled: true }, svgIcon(UI.target));
  btn.addEventListener('click', () => {
    if (here()?.src === 'phone' || !S.phoneOk) { centre(); return; }
    // ask for the phone's own position, right in the click (the first time the browser asks the
    // person); centre once it comes, or on OwnTracks' when it does not (phoneError)
    S.centre = true;
    say(`GPS // ${tr('定位中…')}`);
    navigator.geolocation.getCurrentPosition((pos) => { if (S.running) gotPhone(pos); }, phoneError, GEO);
  });
  const el = h('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group gps-ctrl' }, btn);
  /** @type {IControl} */
  const ctrl = { onAdd: () => el, onRemove: () => { el.remove(); } };
  map.addControl(ctrl, 'top-right');
  S.ctrl = ctrl;
  S.locate = btn;
}

async function draw() {
  const nav = mapNav();
  if (!nav) return;
  try { await nav.init(); } catch { return; }
  const { ml, map } = nav;
  if (!ml || !map || !S.running) return;
  S.map = map;
  ensureLayers(map);
  ensureControl(map);
  const f = S.fix;
  const now = here();
  // the 定位 button: there is a position to go to, or the phone's own can be asked for
  if (S.locate) S.locate.disabled = !now && !(S.phoneOk && S.perm !== 'denied');
  const track = /** @type {GeoJSONSource | undefined} */ (map.getSource('gps-track'));
  const acc = /** @type {GeoJSONSource | undefined} */ (map.getSource('gps-acc'));
  track?.setData({ type: 'FeatureCollection', features: f && f.fix && f.track.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: f.track } }] : [] });
  if (!now) {
    S.marker?.remove();
    S.marker = null;
    acc?.setData({ type: 'FeatureCollection', features: [] });
    const why = f && !f.fix ? f.reason : '';
    say(`GPS // ${why === 'auth' ? tr('登入已過期') : why === 'forbidden' ? tr('沒有權限') : tr('沒有定位')}`, true);
    return;
  }
  acc?.setData({ type: 'FeatureCollection', features: now.acc ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring(now.ll, now.acc)] } }] : [] });
  const { live, old } = colours();
  const colour = now.stale ? old : live;
  for (const id of ['gps-track-line', 'gps-track-glow']) map.setPaintProperty(id, 'line-color', colour);
  map.setPaintProperty('gps-acc-fill', 'fill-color', colour);
  map.setPaintProperty('gps-acc-line', 'line-color', colour);
  if (!S.marker) {
    const el = h('div', { class: 'gps-me', 'aria-hidden': 'true' }, h('span', { class: 'gps-pulse' }), h('span', { class: 'gps-dot' }), h('span', { class: 'gps-age' }));
    S.marker = new ml.Marker({ element: el, anchor: 'center' }).setLngLat(now.ll).addTo(map);
  } else {
    S.marker.setLngLat(now.ll);
  }
  const el = S.marker.getElement();
  el.classList.toggle('stale', now.stale);
  el.classList.toggle('phone', now.src === 'phone');
  const label = now.stale ? ago(Number.isFinite(now.age) ? Math.floor(now.age / 60) : null) : '';
  const age = el.querySelector('.gps-age');
  if (age) age.textContent = label;
  if (now.src === 'phone') say(`GPS // ${tr('手機定位')}${now.acc ? ` ±${Math.round(now.acc)} m` : ''}`);
  else say(`GPS // OwnTracks${SEP}${now.stale ? label : tr('即時')}`, now.stale);
  // 定位 was pressed: centre once the phone's own position is there (phoneError when it is not)
  if (S.centre && now.src === 'phone') {
    S.centre = false;
    centre();
  }
}
