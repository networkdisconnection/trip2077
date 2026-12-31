// PocketBase REST API: the trip record, stored routes, editor log-in, revisions, photo uploads,
// the position, the route planner and the place search.
// Plain fetch() instead of the PocketBase JS SDK: these few calls are all the page needs, and
// there is no extra vendored file to pin and verify (README: 為什麼不用 SDK).
import { tr } from './i18n.js';
import { K, store } from './store.js';

/** @typedef {import('./types.js').Session} Session */
/** @typedef {import('./types.js').Revision} Revision */
/** @typedef {import('./types.js').GpsFix} GpsFix */
/** @typedef {import('./types.js').LngLat} LngLat */
/** @typedef {import('./types.js').Route} Route */
/** @typedef {import('./types.js').RoutePart} RoutePart */
/** @typedef {import('./types.js').LegPoint} LegPoint */
/** @typedef {import('./types.js').Mode} Mode */
/** @typedef {import('./types.js').Found} Found */
/** @typedef {import('./types.js').PlanAnswer} PlanAnswer */

/** The one record of the trip collection (pb_hooks/lib/trip.js uses the same id). */
export const TRIP_ID = 'trip2077dataset';
const TRIP_URL = `/api/collections/trip/records/${TRIP_ID}`;

/**
 * Why a call failed. auth: not logged in, log-in expired or not allowed; conflict: the trip
 * changed since it was loaded; invalid: the server refused the content; rate: too many tries.
 * auth: the log-in is missing or expired (401); forbidden: refused for this network or account (403)
 * challenge: Cloudflare wants its check passed first (cf-mitigated: challenge), not a lost connection
 * @typedef {'network' | 'auth' | 'forbidden' | 'challenge' | 'conflict' | 'invalid' | 'rate' | 'server'} ApiFailure
 */

export class ApiError extends Error {
  /**
   * @param {ApiFailure} kind
   * @param {number} status   HTTP status (0: no response)
   * @param {string} message
   */
  constructor(kind, status, message) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
  }
}

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * @param {unknown} v
 * @returns {v is Session}
 */
export function isSession(v) {
  return isObj(v) && typeof v.token === 'string' && typeof v.id === 'string' && typeof v.email === 'string' && typeof v.exp === 'number';
}

/**
 * The editor's log-in on this device. It stays until LOGOUT or until PocketBase says the token is
 * no good (401): a lost connection, a time-out, Cloudflare's check or a server error never ends
 * it, so the logged-in trip stays readable offline even past the token's 7 days. With a
 * connection, the page renews the token each time it opens (refreshSession).
 * @returns {Session | null}
 */
export function session() {
  return store.get(K.auth, null, isSession);
}

/** Forget the log-in on this device. */
export function logout() {
  store.remove(K.auth);
}

/** PocketBase refused this device's token (401) during this visit: the page says so. */
export let signedOutHere = false;

/**
 * Keep no logged-in copy of the trip on this device (after LOGOUT, a 401, or with no log-in at
 * all): only the public copy may stay for offline use. The one rule for that, used everywhere.
 */
export function dropFullCopy() {
  /** @type {unknown} */
  const kept = store.get(K.trip, null, isObj);
  if (isObj(kept) && !(isObj(kept.trip) && kept.trip.public === true)) store.remove(K.trip);
}

/**
 * PocketBase answered 401 to the token: the log-in is over. Forget it, and the logged-in copy of
 * the trip kept for offline use (a visitor must never see it); the page is told
 * ('trip2077:signedout'). Only for the token still stored: a late answer to an older token must
 * not end a log-in made since.
 * @param {string} token  the one PocketBase refused
 */
function signedOut(token) {
  if (session()?.token !== token) return;
  logout();
  dropFullCopy();
  signedOutHere = true;
  document.dispatchEvent(new CustomEvent('trip2077:signedout'));
}

/**
 * A signal that gives up after `ms`, and whether it was the time that ended it (an
 * AbortController and a timer: AbortSignal.timeout is missing before Safari 16). `done` once the
 * whole answer is in.
 * @param {number} ms
 * @returns {{ signal: AbortSignal, timedOut: () => boolean, done: () => void }}
 */
function deadline(ms) {
  let over = false;
  const ctl = new AbortController();
  const timer = setTimeout(() => { over = true; ctl.abort(); }, ms);
  return { signal: ctl.signal, timedOut: () => over, done: () => clearTimeout(timer) };
}

/**
 * Expiry of a PocketBase token (a JWT), in ms since the epoch; 0 when unreadable.
 * @param {string} token
 */
function tokenExp(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const exp = Reflect.get(JSON.parse(atob(part)), 'exp');
    return typeof exp === 'number' ? exp * 1000 : 0;
  } catch {
    return 0;
  }
}

/**
 * @param {string} url
 * @param {RequestInit & { auth?: boolean, authOn404?: boolean, timeout?: number }} [opts]
 *   auth: send the editor's token (a 401 then ends the log-in: signedOut); authOn404: a 404
 *   means "not allowed" (record rules hide records from guests), so it counts as an expired
 *   log-in, without ending it; timeout: give up after this many ms (a lost connection that
 *   never answers)
 * @returns {Promise<unknown>}
 */
async function call(url, opts = {}) {
  const { auth, authOn404, timeout, ...init } = opts;
  const headers = new Headers(init.headers);
  let token = '';
  if (auth) {
    const s = session();
    if (!s) throw new ApiError('auth', 401, tr('登入已過期，請重新登入'));
    token = s.token;
    headers.set('Authorization', token);
  }
  const limit = timeout ? deadline(timeout) : null;
  /** @type {Response} */
  let res;
  try {
    res = await fetch(url, { ...init, headers, cache: 'no-store', ...(limit ? { signal: limit.signal } : {}) });
  } catch {
    limit?.done();
    throw new ApiError('network', 0, limit?.timedOut() ? tr('連線逾時') : tr('連不到伺服器'));
  }
  // Cloudflare's check (the public address): not a lost connection; the page offers verify.html
  if (res.headers.get('cf-mitigated') === 'challenge') {
    document.dispatchEvent(new CustomEvent('trip2077:challenge'));
    throw new ApiError('challenge', res.status, tr('需要通過 Cloudflare 驗證'));
  }
  /** @type {unknown} */
  let body = null;
  try {
    body = await res.json();
  } catch {
    // the answer stopped coming (the time ran out while it arrived): a lost connection, not a bad reply
    if (limit?.timedOut()) throw new ApiError('network', 0, tr('連線逾時'));
    /* otherwise empty, or an nginx error page */
  } finally {
    limit?.done();
  }
  if (res.ok) return body;
  const message = isObj(body) && typeof body.message === 'string' ? body.message : `HTTP ${res.status}`;
  /** @type {ApiFailure} */
  let kind = 'server';
  if (res.status === 409) kind = 'conflict';
  else if (res.status === 429) kind = 'rate';
  else if (auth && res.status === 401) { kind = 'auth'; signedOut(token); }
  else if (auth && authOn404 && res.status === 404) kind = 'auth';
  else if (res.status === 403) kind = 'forbidden'; // e.g. nginx: home network only
  else if (res.status === 400) kind = 'invalid';
  if (res.status >= 502 && res.status <= 504) throw new ApiError('network', res.status, tr('伺服器暫時沒有回應'));
  throw new ApiError(kind, res.status, message);
}

/**
 * GET as the editor while logged in (PocketBase then sends everything), otherwise as a visitor
 * (the public copy: pb_hooks/lib/public.js). A token PocketBase refuses (401) ends the log-in
 * (call) and the request is repeated as a visitor. That is also how a token that ran out ends:
 * since 0.42 PocketBase answers 401 to any request carrying one, so the first read of the trip
 * settles it (before, it was taken as no log-in at all and only the renewal said 401).
 * @param {string} url
 * @param {number} [timeout]
 * @returns {Promise<unknown>}
 */
async function getAsEditor(url, timeout) {
  if (!session()) return call(url, { timeout });
  try {
    return await call(url, { auth: true, timeout });
  } catch (err) {
    if (!(err instanceof ApiError) || err.kind !== 'auth') throw err;
    return call(url, { timeout });
  }
}

/**
 * Renew this device's log-in (a new 7-day token), when the page opens with a connection. Only a
 * 401 ends the log-in (the token is no good: expired, or the account changed); a lost connection,
 * a time-out, Cloudflare's check or a server error keep it and the trip kept for offline use.
 * @returns {Promise<'ok' | 'signedout' | 'kept' | 'none'>}
 */
export async function refreshSession() {
  const s = session();
  if (!s) return 'none';
  try {
    const r = await call('/api/collections/editors/auth-refresh', { method: 'POST', auth: true, timeout: 10000 });
    const rec = isObj(r) ? r.record : null;
    if (!isObj(r) || typeof r.token !== 'string' || !isObj(rec) || rec.id !== s.id) return 'kept';
    store.set(K.auth, { ...s, token: r.token, email: typeof rec.email === 'string' ? rec.email : s.email, exp: tokenExp(r.token) });
    return 'ok';
  } catch (err) {
    return err instanceof ApiError && err.kind === 'auth' ? 'signedout' : 'kept';
  }
}

/**
 * The trip and its version (the record's `updated`, sent back when saving): as stored for a
 * logged-in editor, the public copy for everyone else.
 * @returns {Promise<{ data: unknown, updated: string }>}
 */
export async function fetchTrip() {
  const rec = await getAsEditor(TRIP_URL, 20000);
  if (!isObj(rec) || typeof rec.updated !== 'string') throw new ApiError('server', 200, tr('回應格式不符'));
  // logged in, yet the public copy came back (PocketBase before 0.42 took a token that had run
  // out as no log-in at all; 0.42 refuses it with 401, see getAsEditor): never put that over the
  // logged-in copy kept here. The page shows the kept one, and the renewal settles it.
  if (session() && isObj(rec.data) && rec.data.public === true) throw new ApiError('server', 200, tr('伺服器這次沒有接受這台裝置的登入'));
  return { data: rec.data, updated: rec.updated };
}

/**
 * Log in as an editor; the log-in stays on this device until LOGOUT or a 401 (session()), the
 * token itself lasting 7 days from each log-in or renewal. From outside the home network
 * PocketBase also wants a Cloudflare Turnstile token (pb_hooks/lib/turnstile.js), good once;
 * without a valid one it answers 403.
 * @param {string} email
 * @param {string} password
 * @param {string} [turnstile]  the Turnstile token of the log-in dialog ('' on the home network)
 * @returns {Promise<Session>}
 */
export async function login(email, password, turnstile = '') {
  const r = await call('/api/collections/editors/auth-with-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(turnstile ? { identity: email, password, 'cf-turnstile-response': turnstile } : { identity: email, password }),
  });
  const rec = isObj(r) ? r.record : null;
  if (!isObj(r) || typeof r.token !== 'string' || !isObj(rec) || typeof rec.id !== 'string') throw new ApiError('server', 200, tr('回應格式不符'));
  const s = { token: r.token, id: rec.id, email: typeof rec.email === 'string' ? rec.email : email, exp: tokenExp(r.token) };
  store.set(K.auth, s);
  return s;
}

/**
 * Save the whole trip. `base` is the version the edit started from: PocketBase refuses the
 * save (conflict) when the stored trip is newer. The data travels as a JSON string so its key
 * order is kept (pb_hooks/lib/trip.js).
 * @param {unknown} data
 * @param {string} base
 * @param {string} note   label of the revision that keeps the previous version
 * @returns {Promise<{ updated: string }>}
 */
export async function saveTrip(data, base, note) {
  const rec = await call(TRIP_URL, {
    method: 'PATCH',
    auth: true,
    authOn404: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: JSON.stringify(data), base, note }),
  });
  if (!isObj(rec) || typeof rec.updated !== 'string') throw new ApiError('server', 200, tr('回應格式不符'));
  return { updated: rec.updated };
}

/**
 * The kept versions, newest first (without their data).
 * @returns {Promise<Revision[]>}
 */
export async function listRevisions() {
  const r = await call('/api/collections/trip_revisions/records?sort=-created&perPage=50&fields=id,created,savedAt,note', { auth: true });
  const items = isObj(r) && Array.isArray(r.items) ? r.items : [];
  return items.filter(isObj).map((x) => ({ id: String(x.id), created: String(x.created), savedAt: String(x.savedAt || ''), note: String(x.note || '') }));
}

/**
 * The data of one kept version. (Not with ?fields=data: PocketBase picks fields by
 * re-encoding the JSON, which sorts the keys of nested objects.)
 * @param {string} id
 * @returns {Promise<unknown>}
 */
export async function revisionData(id) {
  const r = await call(`/api/collections/trip_revisions/records/${encodeURIComponent(id)}`, { auth: true, authOn404: true });
  if (!isObj(r)) throw new ApiError('server', 200, tr('回應格式不符'));
  return r.data;
}

/**
 * @param {unknown} v
 * @returns {v is number}
 */
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * The phone's current position and today's track, for the map (editors only). Kept in memory
 * by the caller: never put it in a URL or localStorage.
 * @returns {Promise<GpsFix>}
 */
export async function fetchGps() {
  const r = await call('/api/trip/gps', { auth: true });
  if (!isObj(r)) throw new ApiError('server', 200, tr('回應格式不符'));
  if (r.fix !== true || !isNum(r.lat) || !isNum(r.lon)) return { fix: false, reason: typeof r.reason === 'string' ? r.reason : '' };
  /** @type {LngLat[]} */
  const track = [];
  for (const p of Array.isArray(r.track) ? r.track : []) if (Array.isArray(p) && isNum(p[0]) && isNum(p[1])) track.push([p[0], p[1]]);
  return { fix: true, lat: r.lat, lon: r.lon, acc: isNum(r.acc) ? r.acc : null, age: isNum(r.age) ? r.age : null, stale: r.stale !== false, track };
}

/**
 * @param {unknown} v
 * @returns {LngLat[] | null}
 */
function coords(v) {
  if (!Array.isArray(v) || v.length < 2) return null;
  /** @type {LngLat[]} */
  const out = [];
  for (const p of v) {
    if (!Array.isArray(p) || !isNum(p[0]) || !isNum(p[1])) return null;
    out.push([p[0], p[1]]);
  }
  return out;
}

/**
 * A stored route's parts, checked piece by piece (null if any piece is not what the page draws).
 * @param {unknown} v
 * @returns {RoutePart[] | null}
 */
export function routeParts(v) {
  if (!Array.isArray(v) || !v.length) return null;
  /** @type {RoutePart[]} */
  const out = [];
  for (const p of v) {
    if (!isObj(p)) return null;
    if (p.k === 'x') {
      if (typeof p.st !== 'string') return null;
      out.push({ k: 'x', st: p.st });
      continue;
    }
    const c = coords(p.c);
    if (!c || !isNum(p.m)) return null;
    if (p.k === 'rail' && typeof p.line === 'string' && isNum(p.n)) out.push({ k: 'rail', line: p.line, n: p.n, m: p.m, c });
    else if ((p.k === 'walk' || p.k === 'car') && isNum(p.s)) out.push(p.straight === true ? { k: p.k, m: p.m, s: p.s, c, straight: true } : { k: p.k, m: p.m, s: p.s, c });
    else return null;
  }
  return out;
}

/**
 * The computed routes of the trip's legs (/api/trip/legs, pb_hooks/lib/routes.js legRoutes):
 * every leg's for a logged-in editor; for visitors only the legs away from the hotels. (The
 * routes collection itself is for editors only.)
 * @returns {Promise<Route[]>}
 */
export async function fetchRoutes() {
  const r = await getAsEditor('/api/trip/legs', 20000);
  const items = isObj(r) && Array.isArray(r.items) ? r.items : null;
  if (!items) throw new ApiError('server', 200, tr('回應格式不符'));
  /** @type {Route[]} */
  const out = [];
  for (const it of items) {
    if (!isObj(it) || typeof it.key !== 'string') continue;
    const parts = routeParts(it.parts);
    if (parts) out.push({ key: it.key, status: 'ok', parts });
  }
  return out;
}

/**
 * @param {unknown} v
 * @returns {LegPoint | null}
 */
function legPoint(v) {
  if (!isObj(v) || typeof v.name !== 'string') return null;
  const c = coords([v.ll, v.ll]);
  return c ? { ll: c[0], name: v.name } : null;
}

/**
 * The planner's answer, checked: the route, or why there is none (ok: false with a reason).
 * @param {unknown} r
 * @returns {PlanAnswer}
 */
function planAnswer(r) {
  if (!isObj(r)) throw new ApiError('server', 200, tr('回應格式不符'));
  if (r.ok !== true) return { ok: false, reason: typeof r.reason === 'string' ? r.reason : tr('算不出路線') };
  const a = legPoint(r.a);
  const b = legPoint(r.b);
  const parts = routeParts(r.parts);
  if (!a || !b || !parts) throw new ApiError('server', 200, tr('回應格式不符'));
  return { ok: true, approx: r.approx === true, a, b, fromSt: typeof r.fromSt === 'string' ? r.fromSt : null, toSt: typeof r.toSt === 'string' ? r.toSt : null, parts };
}

/**
 * The editors' planner: a route between two places of the trip, by place id (no coordinates
 * in the URL; PocketBase keeps the route like the trip's legs).
 * @param {string} from
 * @param {string} to
 * @param {Mode} mode
 * @returns {Promise<PlanAnswer>}
 */
export async function planRoute(from, to, mode) {
  const q = new URLSearchParams({ from, to, mode });
  return planAnswer(await call(`/api/trip/route?${q}`, { auth: true }));
}

/**
 * The planner when an end is not a place of the trip: a place found by search, or where the
 * phone is. Each end is a place id or a point "@<lng>,<lat>"; they travel in the body (POST),
 * so no URL or log has them, and PocketBase computes the route without keeping it.
 * @param {string} from
 * @param {string} to
 * @param {Mode} mode
 * @returns {Promise<PlanAnswer>}
 */
export async function planRouteAt(from, to, mode) {
  const body = JSON.stringify({ from, to, mode });
  return planAnswer(await call('/api/trip/route', { method: 'POST', auth: true, headers: { 'Content-Type': 'application/json' }, body }));
}

/**
 * Places by name for the planner (PocketBase asks OpenStreetMap's Nominatim; editors only). The
 * words travel in the body (POST), never in a URL. ok: false with a reason when the search
 * service could not answer.
 * @param {string} q
 * @param {'zh' | 'th'} lang  the language the names should come in
 * @returns {Promise<{ ok: true, items: Found[] } | { ok: false, reason: string }>}
 */
export async function searchPlaces(q, lang) {
  const body = JSON.stringify({ q, lang });
  const r = await call('/api/trip/search', { method: 'POST', auth: true, headers: { 'Content-Type': 'application/json' }, body, timeout: 30000 });
  if (!isObj(r)) throw new ApiError('server', 200, tr('回應格式不符'));
  if (r.ok !== true) return { ok: false, reason: typeof r.reason === 'string' ? r.reason : tr('搜尋服務暫時連不到，稍後再試') };
  /** @type {Found[]} */
  const items = [];
  for (const it of Array.isArray(r.items) ? r.items : []) {
    if (!isObj(it) || typeof it.name !== 'string' || !it.name) continue;
    const c = coords([it.ll, it.ll]);
    if (c) items.push({ name: it.name, sub: typeof it.sub === 'string' ? it.sub : '', ll: c[0] });
  }
  return { ok: true, items };
}

/**
 * Upload a photo; returns its site path for a place's img list.
 * @param {Blob} blob
 * @param {string} filename
 * @returns {Promise<string>}
 */
export async function uploadPhoto(blob, filename) {
  const form = new FormData();
  form.append('file', blob, filename);
  const rec = await call('/api/collections/photos/records', { method: 'POST', auth: true, body: form });
  if (!isObj(rec) || typeof rec.id !== 'string' || typeof rec.file !== 'string') throw new ApiError('server', 200, tr('回應格式不符'));
  return `/api/files/photos/${rec.id}/${rec.file}`;
}
