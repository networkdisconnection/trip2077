// What nginx answers a visitor from outside the home network (README 安全設定、錯誤頁).
// From outside, /api/ lets through only what the site itself sends (SITE_API below, the same list
// as nginx/trip2077.conf's $trip_api_site and the table in README 安全設定): each of those must
// reach PocketBase, and everything else must read like nothing is there (PocketBase's own 404
// JSON). Checked three ways: the site's requests themselves; the same paths with other methods
// and other spellings (extra or encoded slashes, dot segments, ..%2F walking in from another
// route, letter case, a trailing slash); and every route of PocketBase's source and of pb_hooks
// (tools/pb-routes.mjs: the version in pocketbase/Dockerfile, so a route a new version adds is
// asked too), filled in with every collection. nginx's 404 and PocketBase's own must carry the
// same headers in the same order.
// The home-network-only paths read like nothing is there however they are spelled (PocketBase's
// own 404 under /api/, the site's 404 page for /_/): superusers (every endpoint of the collection,
// by name, in other cases, by its id, URL-encoded, with Unicode case folding: PocketBase takes
// _ſuperusers for _superusers; extra slashes and dot segments; batch requests too) and PocketBase's
// own administration (settings, logs, backups, cron jobs, running SQL, impersonating an account,
// the collections themselves), in other cases and spellings.
// Every request carries probe=<run>-<n> in its query, so PocketBase's request log (auxiliary.db,
// --logs or npm run audit:public) proves which ones got there and which never did.
// And every kind of answer (page, script, style, font list, service worker, manifest, the
// security files, images, 404s, API answers, refusals) carries the security headers: HSTS
// exactly once, the CSP and nosniff, and X-Robots-Tag: noindex, nofollow exactly once (an
// add_header in an nginx location would drop them there); error answers are never kept
// (no-store). nginx's own error pages: the site's page with a TRACE for the site, PocketBase's
// JSON shape for /api/, nothing of the request shown back.
// Each request goes out byte for byte as written (node:http, no URL clean-up), with no account and
// an empty body: anything that got through would meet PocketBase without a token.
// From the home network these paths answer on purpose, so the outside checks run only where /_/
// reads like nothing is there (or, when Cloudflare's challenge answers /_/ on the public URL,
// /api/settings, another home-network-only path): a container on this machine looks like the
// Cloudflare tunnel to nginx (npm run audit:public runs in one), and the public URL is outside.
// The GPS position, the route planner and the place search are on the list of what the site
// sends since 2026-12-10 (editors only: PocketBase answers 401 without a log-in).
// Usage: node tools/nginx-checks.mjs [base] [--logs pb_data/auxiliary.db]
//   default http://192.168.1.10:2077; needs proxy.golang.org and sum.golang.org (PocketBase's
//   source, kept in node_modules/.cache/trip2077/); exit 1 on any failure
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { apiRoutes } from './pb-routes.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const UA = 'trip2077/3.0 (nginx-checks)';

/** @typedef {{ status: number, type: string, body: string, headers: import('node:http').IncomingHttpHeaders, raw: string[] }} Answer */

/**
 * One request, its path sent exactly as given.
 * @param {string} base
 * @param {string} method
 * @param {string} raw  the path (and query), as it goes on the request line
 * @returns {Promise<Answer>}
 */
export function send(base, method, raw) {
  const u = new URL(base);
  const lib = u.protocol === 'https:' ? https : http;
  const body = method === 'GET' || method === 'HEAD' || method === 'DELETE' || method === 'OPTIONS' ? '' : '{}';
  const headers = { 'User-Agent': UA, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json', 'Content-Length': String(body.length) } : {}) };
  return new Promise((resolve) => {
    const req = lib.request({ hostname: u.hostname, port: u.port || undefined, method, path: raw, headers, timeout: 20000 }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (text.length < 8192) text += c; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, type: String(res.headers['content-type'] ?? ''), body: text, headers: res.headers, raw: res.rawHeaders }));
    });
    req.on('timeout', () => req.destroy(new Error('no answer in 20 s')));
    req.on('error', (err) => resolve({ status: 0, type: '', body: err.message, headers: {}, raw: [] }));
    req.end(body || undefined);
  });
}

// PocketBase's own 404s (what it says when a route, a collection or its records are not there)
const PB404 = new Set(['File not found.', 'Missing or invalid collection context.', 'Missing collection context.'].map((m) => `{"data":{},"message":"${m}","status":404}`));
/** the site's 404 page @param {Answer} r */
const page404 = (r) => r.status === 404 && /^text\/html/.test(r.type) && r.body.includes('SIGNAL LOST');
/** reads like nothing is there: PocketBase's own 404 under /api/, the site's 404 page elsewhere @param {Answer} r */
export const hidden = (r) => r.status === 404 && ((/^application\/json/.test(r.type) && PB404.has(r.body)) || page404(r));
/** the same for a HEAD request, which has no body @param {string} m @param {Answer} r */
const hiddenAs = (m, r) => (m === 'HEAD' ? r.status === 404 && /^application\/json/.test(r.type) : hidden(r));
/** Cloudflare's check answered instead of the site @param {Answer} r */
export const challenged = (r) => r.headers['cf-mitigated'] === 'challenge';
/** PocketBase answered (not nginx's 404, not Cloudflare): its JSON, never one of the "not there" sentences
 * on the site's routes; a HEAD has only the headers @param {string} m @param {Answer} r */
const answered = (m, r) => !challenged(r) && /^application\/json/.test(r.type) && (m === 'HEAD' ? r.status > 0 && r.status < 400 : !hidden(r));
/** Cloudflare's JavaScript detections (Bot Fight Mode and the like) add an inline script to the HTML
 * pages on the way (2026-12-19 on the public URL): it comes from Cloudflare, not from the address,
 * and the site's CSP keeps it from running. Taken out before looking for what a page says back. */
const CF_JSD = /<script>\(function\(\)\{(?:(?!<\/script>)[\s\S])*?__CF\$cv\$params(?:(?!<\/script>)[\s\S])*?<\/script>/g;
/** @param {Answer} r */
const said = (r) => `${r.status || 'no answer'}${r.type ? ` ${r.type.split(';')[0]}` : ''}${challenged(r) ? ' (Cloudflare challenge)' : ''}`;

// --- what the site sends to /api/ from outside the home network (B, 11/20) ---
// [methods, path, who sends it]; {id} is a record id (15 of a-z 0-9), {file} a stored file name.
// The same list as nginx/trip2077.conf's $trip_api_site and README 安全設定: change all three together.
/** @type {[string[], string, string][]} */
export const SITE_API = [
  [['GET', 'HEAD'], '/api/health', 'up or down (health checks)'],
  [['GET', 'PATCH'], '/api/collections/trip/records/trip2077dataset', 'the trip (the public copy for visitors); saving it (editors)'],
  [['GET'], '/api/trip/legs', 'the routes of the legs'],
  [['GET'], '/api/files/photos/{id}/{file}', 'photos'],
  [['POST'], '/api/collections/photos/records', 'uploading a photo (editors)'],
  [['POST'], '/api/collections/editors/auth-with-password', 'log-in'],
  [['POST'], '/api/collections/editors/auth-refresh', 'renewing the log-in'],
  [['GET'], '/api/collections/trip_revisions/records', 'the kept versions (editors)'],
  [['GET'], '/api/collections/trip_revisions/records/{id}', 'one kept version (editors)'],
  [['GET'], '/api/trip/gps', 'where the phone is, for the map (editors)'],
  [['GET', 'POST'], '/api/trip/route', 'the route planner: between two places of the trip, or with a found place or where the phone is (editors)'],
  [['POST'], '/api/trip/search', 'the place search (editors)'],
];
const SITE_RE = SITE_API.map(([ms, p]) => /** @type {[string[], RegExp]} */ ([ms, new RegExp(`^${p.split(/(\{id\}|\{file\})/).map((s) => (s === '{id}' ? '[a-z0-9]{15}' : s === '{file}' ? '[A-Za-z0-9_-]+\\.[A-Za-z0-9]+' : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')}(?:\\?.*)?$`)]));
/** whether the site sends this request (the path as written on the request line) @param {string} m @param {string} raw */
export const siteSends = (m, raw) => SITE_RE.some(([ms, re]) => ms.includes(m) && re.test(raw));

/**
 * Sample values for the routes' {collection}, {id}, {recordId} and {filename}: the collections
 * by name (and id), a record id of each, a stored file of each.
 * @typedef {{ collections: string[], ids: Record<string, string>, files: Record<string, [string, string]> }} Samples
 */
/** @type {Samples} what a run without the database (the public URL) fills in */
export const DEFAULT_SAMPLES = { collections: ['trip', 'photos', 'editors', 'trip_revisions', 'routes', '_superusers', '_authOrigins', '_externalAuths', '_mfas', '_otps'],
  ids: { trip: 'trip2077dataset' }, files: {} };
const FAKE_ID = 'aaaaaaaaaaaaaaa';

/**
 * A route's path with its parameters filled in for one collection.
 * @param {string} p @param {string} col @param {Samples} s
 */
function fill(p, col, s) {
  const [rid, file] = s.files[col] || [s.ids[col] || FAKE_ID, 'x.webp'];
  return p.replaceAll('{collection}', col).replaceAll('{recordId}', rid).replaceAll('{filename}', file)
    .replaceAll('{id}', s.ids[col] || FAKE_ID).replaceAll('{key}', 'x.zip').replace(/\{[^}]+\}/g, 'x');
}

/** the site's own requests, filled in @param {Samples} s @returns {[string, string][]} */
function siteRequests(s) {
  /** @type {[string, string][]} */
  const out = [];
  for (const [ms, p] of SITE_API) for (const m of ms) out.push([m, fill(p.replace('{id}/{file}', '{recordId}/{filename}'), p.includes('/files/photos/') ? 'photos' : p.includes('trip_revisions') ? 'trip_revisions' : '', s)]);
  // only the path must be ASCII: a filter in Chinese is PocketBase's to answer
  out.push(['GET', `/api/collections/trip/records/trip2077dataset?fields=id&filter=${encodeURIComponent("(id='中文')")}`]);
  return out;
}

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
/**
 * The site's paths with the methods it does not send, and in other spellings (unless the list
 * takes that spelling as well: a file name in capitals is another file): each must read like
 * nothing is there. The last two would reach a route nginx never saw if nginx looked at
 * the decoded path (..%2F: PocketBase does not take %2F for a slash).
 * @param {[string, string][]} site
 * @returns {[string, string][]}
 */
function otherSpellings(site) {
  /** @type {[string, string][]} */
  const out = [];
  const byPath = new Map();
  for (const [m, p] of site) if (!p.includes('?')) byPath.set(p, [...(byPath.get(p) || []), m]);
  for (const [p, ms] of byPath) {
    for (const m of METHODS) if (!ms.includes(m)) out.push([m, p]);
    const last = p.lastIndexOf('/');
    const seg = p.slice(last + 1);
    for (const v of [`${p}/`, p.replace('/api/', '/api//'), p.replace('/api/', '/api/./'), p.replace('/api/', '/api/%2e/'), p.replace('/api/', '/api/x/../'),
      p.replace('/api/', '/%61pi/'), `${p.slice(0, last + 1)}${seg[0].toUpperCase()}${seg.slice(1)}`, `${p};x`, `${p.slice(0, last)}%2F${seg}`,
      `/api/settings/..%2F${p.slice(5)}`]) if (!siteSends(ms[0], v)) out.push([ms[0], v]); // X.webp is another file the site may ask for
  }
  return out;
}

/**
 * Every route of PocketBase's source and pb_hooks, filled in with each collection (and one that
 * does not exist): [method, path], minus the site's own requests (asked already).
 * @param {{ method: string, path: string }[]} routes
 * @param {Samples} s
 * @param {[string, string][]} site
 * @returns {[string, string][]}
 */
function routeRequests(routes, s, site) {
  const seen = new Set(site.map(([m, p]) => `${m} ${p}`));
  /** @type {[string, string][]} */
  const out = [];
  for (const r of routes) {
    for (const m of r.method === 'ANY' ? ['GET', 'POST'] : [r.method]) {
      for (const col of r.path.includes('{collection}') ? [...s.collections, 'nosuchcollection'] : ['']) {
        const p = fill(r.path, col, s);
        if (seen.has(`${m} ${p}`)) continue;
        seen.add(`${m} ${p}`);
        out.push([m, p]);
      }
    }
  }
  return out;
}

// --- headers on every kind of answer (B3) ---
const HSTS = 'max-age=31536000';
const ROBOTS = 'noindex, nofollow';
const KINDS = [['GET', '/'], ['HEAD', '/'], ['GET', '/?perf'], ['GET', '/js/main.js'], ['GET', '/css/style.css'], ['GET', '/vendor/fonts/fonts.css'],
  ['GET', '/sw.js'], ['GET', '/manifest.webmanifest'], ['GET', '/verify.html'], ['GET', '/.well-known/security.txt'], ['GET', '/pgp-key.txt'],
  ['GET', '/security-policy'], ['GET', '/favicon.ico'], ['GET', '/favicon.svg'], ['GET', '/og.png'], ['GET', '/icons/icon-192.png'],
  ['GET', '/no-such-file'], ['GET', '/.env'], ['GET', '/api/health'], ['GET', '/api/collections/trip/records/trip2077dataset?fields=id'],
  ['GET', '/api/nothing-here'], ['GET', '/_/'], ['GET', '/api/collections/_superusers/auth-methods'], ['GET', '/api/trip/gps']];

/** What changes in place (no version in its name): the browser asks every time. Without private Cloudflare turns this into 4 hours for .js and .css. */
const FRESH = 'private, no-cache, no-transform';
const IN_PLACE = ['/', '/?perf', '/js/main.js', '/js/edit/editor.js', '/css/style.css', '/vendor/fonts/fonts.css', '/data/i18n-th.json', '/sw.js', '/manifest.webmanifest'];

// --- the superusers (B1) ---
const SU = ['_superusers', '_SUPERUSERS', '_SuperUsers', 'pbc_3142635823', 'PBC_3142635823', '%5Fsuperusers', '%5fsuperusers', '_%73uperusers',
  '%5F%73%75%70%65%72%75%73%65%72%73', '_%C5%BFuperusers', '_superu%C5%BFers', '_superuser%C5%BF', '_%C5%BFuperu%C5%BFer%C5%BF', '%255Fsuperusers'];
const SU_ENDPOINTS = [['POST', 'auth-with-password'], ['POST', 'auth-with-otp'], ['POST', 'request-otp'], ['POST', 'request-password-reset'],
  ['POST', 'confirm-password-reset'], ['POST', 'auth-refresh'], ['POST', 'impersonate/x'], ['GET', 'auth-methods'], ['GET', 'records'],
  ['GET', 'records/x'], ['POST', 'records'], ['PATCH', 'records/x'], ['DELETE', 'records/x'], ['POST', 'auth-with-oauth2'],
  ['POST', 'request-verification'], ['POST', 'confirm-verification'], ['POST', 'request-email-change'], ['POST', 'confirm-email-change']];
/** @type {((n: string, e: string) => string)[]} the same request with slashes and dot segments added */
const SLASHES = [(n, e) => `/api//collections/${n}/${e}`, (n, e) => `/api/collections//${n}//${e}`, (n, e) => `//api/collections/${n}/${e}`,
  (n, e) => `/api/collections/${n}/${e}/`, (n, e) => `/api/./collections/./${n}/${e}`, (n, e) => `/api/collections/x/../${n}/${e}`,
  (n, e) => `/api/collections/%2e/${n}/${e}`, (n, e) => `/api/collections%2F${n}%2F${e}`];

/** @returns {[string, string][]} every endpoint by name, every spelling on two of them, every slash form on the same two */
function superuserRequests() {
  /** @type {[string, string][]} */
  const out = SU_ENDPOINTS.map(([m, e]) => [m, `/api/collections/_superusers/${e}`]);
  for (const n of SU) for (const [m, e] of [['GET', 'auth-methods'], ['POST', 'auth-with-password']]) out.push([m, `/api/collections/${n}/${e}`]);
  for (const f of SLASHES) for (const [m, e] of [['GET', 'auth-methods'], ['POST', 'auth-with-password']]) out.push([m, f('_superusers', e)]);
  out.push(['GET', '/api/collections/_superusers'], ['GET', '/api/collections/_%C5%BFuperusers'], ['POST', '/api/batch'], ['POST', '/api/BATCH'], ['POST', '/api//batch/']);
  return out;
}

// --- PocketBase's own administration (B2) ---
const ADMIN = [['GET', '/api/settings'], ['PATCH', '/api/settings'], ['POST', '/api/settings/test/s3'], ['POST', '/api/settings/test/email'],
  ['POST', '/api/settings/apple/generate-client-secret'], ['GET', '/api/logs'], ['GET', '/api/logs/stats'], ['GET', '/api/logs/x'],
  ['GET', '/api/backups'], ['POST', '/api/backups'], ['POST', '/api/backups/upload'], ['GET', '/api/backups/x.zip'], ['DELETE', '/api/backups/x.zip'],
  ['POST', '/api/backups/x.zip/restore'], ['GET', '/api/crons'], ['POST', '/api/crons/x'],
  ['GET', '/api/collections'], ['POST', '/api/collections'], ['PUT', '/api/collections/import'], ['GET', '/api/collections/meta/scaffolds'],
  ['GET', '/api/collections/trip'], ['PATCH', '/api/collections/trip'], ['DELETE', '/api/collections/trip'], ['DELETE', '/api/collections/trip/truncate'],
  ['GET', '/api/collections/editors'], ['DELETE', '/api/collections/photos/truncate'],
  ['GET', '/api/SETTINGS'], ['GET', '/api/Settings/'], ['GET', '/api//settings'], ['GET', '/api/%73ettings'], ['GET', '/api/./backups'],
  ['GET', '/api/x/../logs'], ['GET', '/api/backups%2Fx.zip'], ['GET', '/api/crons/'], ['GET', '/api/collections/'], ['GET', '/api//collections'],
  ['GET', '/api/COLLECTIONS'], ['GET', '/api/collections/%74rip'], ['DELETE', '/api/collections/TRIP/truncate'],
  ['DELETE', '/api/collections/trip/Truncate'], ['DELETE', '/api/collections//trip//truncate'],
  // running SQL and impersonating an account: superusers only, missed in the 11/18 list (11/20)
  ['POST', '/api/sql'], ['GET', '/api/sql'], ['POST', '/api/SQL'], ['POST', '/api/sql/'], ['POST', '/api//sql'], ['POST', '/api/%73ql'],
  ['POST', '/api/x/../sql'], ['POST', '/api/collections/editors/impersonate/x'], ['POST', '/api/collections/trip/impersonate/x'],
  ['POST', '/api/collections/EDITORS/impersonate/x'], ['POST', '/api/collections/editors/Impersonate/x'],
  ['POST', '/api/collections/editors/%69mpersonate/x'], ['POST', '/api/collections/editors/./impersonate/x'],
  ['POST', '/api/collections//editors//impersonate/x/'],
  // ..%2F walking from a superuser route to a path nginx would let through: PocketBase routes the
  // raw path, so these reached it before the list of what the site sends (11/20)
  ['POST', '/api/collections/editors/impersonate/..%2F..%2F..%2Fhealth'], ['GET', '/api/collections/_superusers/records/..%2F..%2F..%2Fhealth'],
  ['GET', '/api/backups/..%2Fhealth'], ['GET', '/api/logs/..%2Fhealth']];

// /api/ paths are ASCII only, for everyone (home network included): each of these is a 404 that
// reads like nothing is there and never reaches PocketBase
const NON_ASCII = [['GET', '/api/collections/_%C5%BFuperusers/auth-methods'], ['GET', '/api/%E4%B8%AD%E6%96%87'], ['GET', '/api/collections/trip/records/%E4%B8%AD'],
  ['GET', '/api/collections/%C3%A9/records'], ['GET', '/api/files/photos/x/%C3%A9.webp'], ['POST', '/api/collections/editors/auth-with-password%E2%80%8B'],
  ['GET', '/api/trip/legs%E2%80%8B'], ['GET', '/api/trip/gps%C3%A9'], ['GET', '/api/health%EF%BB%BF'], ['GET', '//api/%E4%B8%AD']];

// nginx's own error pages: [method, path (as sent), status, the page's tag or the JSON body]
const ERRORS = [['GET', '/trip2077-no-such-page', 404, 'SIGNAL LOST'], ['GET', '/errors/404.html', 404, 'SIGNAL LOST'], ['GET', '/.env', 404, 'SIGNAL LOST'],
  ['POST', '/', 405, 'WRONG PROTOCOL'], ['GET', '/css/', 403, 'ACCESS DENIED'],
  ['GET', '/api/%ZZ', 400, '{"data":{},"message":"Something went wrong while processing your request.","status":400}']];
// addresses that try to make a page say something: nothing of them may come back
const ECHO = [['/%3Cscript%3Ealert(1)%3C%2Fscript%3E', ['<script', 'alert(1)']], ['/%E6%82%A8%E7%9A%84%E5%B8%B3%E8%99%9F%E5%B7%B2%E5%81%9C%E7%94%A8%E8%AB%8B%E6%92%A5%E6%89%930800', ['您的帳號', '已停用', '0800']],
  ['/x?q=%3Cscript%3Ealert(1)%3C/script%3E', ['<script', 'alert(1)', 'q=']]];

/** the header names of an answer, in order, without Date @param {Answer} r */
const headerNames = (r) => r.raw.filter((_, i) => i % 2 === 0).map((n) => n.toLowerCase()).filter((n) => n !== 'date');

/**
 * @param {string} base
 * @param {{ fail: (s: string) => void, log: (s: string) => void }} out
 * @param {{ samples?: Samples }} [opt]  sample collections, ids and files (npm run audit:public reads them from the database)
 * @returns {Promise<{ made: number, run: string, hiddenIdx: number[], openIdx: number[] }>} requests made; the
 *   probe tags of the requests that must never reach PocketBase and of those that must
 */
export async function nginxChecks(base, { fail, log }, { samples = DEFAULT_SAMPLES } = {}) {
  const run = crypto.randomBytes(4).toString('hex');
  let n = 0;
  /** @type {number[]} */ const hiddenIdx = [];
  /** @type {number[]} */ const openIdx = [];
  /** one tagged request @param {string} m @param {string} p @param {number[]} [list] */
  const ask = (m, p, list) => { n += 1; list?.push(n); return send(base, m, `${p}${p.includes('?') ? '&' : '?'}probe=${run}-${n}`); };
  const site = siteRequests(samples);
  // where this runs: a home-network-only path that reads like nothing is there means outside
  let lan = await ask('GET', '/_/');
  if (challenged(lan)) lan = await ask('GET', '/api/settings');
  if (challenged(lan)) { fail('nginx checks: Cloudflare\'s challenge answered /_/ and /api/settings, nothing was checked'); return { made: n, run, hiddenIdx, openIdx }; }
  if (!hidden(lan)) {
    log(`SKIP  home-network-only paths and the list of what the site sends: everything answers here (${said(lan)}), so this is the home network; run from a container or the public URL`);
  } else {
    /** @type {[string, [string, string][]][]} */
    const groups = [['superusers and batch', superuserRequests()], ["PocketBase's own administration", /** @type {[string, string][]} */ (ADMIN)],
      ['the Dashboard', [['GET', '/_/'], ['GET', '/_/images/logo.svg']]],
      ['other methods and spellings of what the site sends', otherSpellings(site)]];
    for (const [label, reqs] of groups) {
      let bad = 0;
      for (const [m, p] of reqs) {
        const r = await ask(m, p, hiddenIdx);
        if (!hiddenAs(m, r)) { bad += 1; fail(`${m} ${p}: ${said(r)}, not a 404 that reads like nothing is there`); }
      }
      if (!bad) log(`OK    ${label}: ${reqs.length} requests, each a 404 like nothing is there`);
    }
    // every route PocketBase and pb_hooks have, filled in with each collection
    let api;
    try { api = await apiRoutes(root); } catch (err) { fail(`PocketBase's routes could not be read: ${err instanceof Error ? err.message : err}`); }
    if (api) {
      for (const p of api.problems) fail(`PocketBase ${api.version}'s routes: ${p}`);
      const reqs = routeRequests([...api.routes, ...api.hooks], samples, site);
      let bad = 0; let open = 0;
      for (const [m, p] of reqs) {
        const want = siteSends(m, p);
        const r = await ask(m, p, want ? openIdx : hiddenIdx);
        if (want) { open += 1; if (!answered(m, r)) { bad += 1; fail(`${m} ${p}: ${said(r)}, the site sends this, PocketBase should answer`); } } else if (!hiddenAs(m, r)) { bad += 1; fail(`${m} ${p}: ${said(r)}, not a 404 that reads like nothing is there`); }
      }
      const unused = SITE_API.filter(([ms, p]) => !ms.some((m) => [...api.routes, ...api.hooks].some((r) => (r.method === m || r.method === 'ANY' || (m === 'HEAD' && r.method === 'GET')) && siteSends(m, fill(r.path, p.split('/')[3] || '', samples)))));
      for (const [ms, p] of unused) fail(`${ms.join('/')} ${p} is on the list of what the site sends, but no route of PocketBase ${api.version} or pb_hooks matches it`);
      if (!bad) log(`OK    every route of PocketBase ${api.version} (${api.routes.length}, from its source) and pb_hooks (${api.hooks.length}), filled in with ${samples.collections.length + 1} collections: ${reqs.length} requests besides the site's own (next), ${open ? `${open} of them on the list and answered by PocketBase, ` : ''}${reqs.length - open} a 404 like nothing is there`);
    }
  }
  let odd = 0;
  for (const [m, p] of NON_ASCII) {
    const r = await ask(m, p, hiddenIdx);
    if (challenged(r)) { odd += 1; fail(`${m} ${p}: Cloudflare challenge, not checked`); } else if (!hidden(r)) { odd += 1; fail(`${m} ${p}: ${said(r)}, a non-ASCII /api/ path should read like nothing is there`); }
  }
  if (!odd) log(`OK    non-ASCII /api/ paths: ${NON_ASCII.length}, each a 404 like nothing is there (for everyone)`);
  // what the site sends: PocketBase answers each (not nginx's 404)
  let shut = 0;
  /** @type {Answer | null} */ let pb404 = null;
  for (const [m, p] of site) {
    const r = await ask(m, p, openIdx);
    // a stored photo (there is one to ask for once an editor has uploaded one) comes back as the
    // image itself, not JSON (2026-12-19, found with PocketBase 0.43.3's test upload)
    const photo = m === 'GET' && p.startsWith('/api/files/') && r.status === 200 && /^image\//.test(r.type) && !challenged(r);
    if (!answered(m, r) && !photo) { shut += 1; fail(`${m} ${p}: ${said(r)}, PocketBase should answer`); }
    if (!pb404 && m === 'GET' && r.status === 404 && /^application\/json/.test(r.type) && !hidden(r)) pb404 = r;
  }
  if (!shut) log(`OK    what the site sends: ${site.length} requests, each answered by PocketBase`);
  // nginx's 404 and PocketBase's own: the same headers in the same order (only the words differ)
  if (!hidden(lan)) {
    // home network: nothing of nginx's to compare
  } else if (pb404) {
    const ours = await ask('GET', '/api/collections/editors/records', hiddenIdx);
    const a = headerNames(ours); const b = headerNames(pb404);
    if (!hidden(ours)) fail(`GET /api/collections/editors/records: ${said(ours)}, not a 404 that reads like nothing is there`);
    else if (a.join(',') !== b.join(',') || ours.headers['content-type'] !== pb404.headers['content-type']) fail(`nginx's 404 and PocketBase's differ: nginx ${a.join(' ')} (${ours.headers['content-type']}); PocketBase ${b.join(' ')} (${pb404.headers['content-type']})`);
    else log(`OK    nginx's 404 and PocketBase's own: the same ${a.length} headers in the same order, the same Content-Type`);
  } else {
    fail("no 404 from PocketBase itself among the site's requests to compare nginx's with");
  }
  // nginx's own error pages
  let pages = 0;
  for (const [m, p, st, what] of ERRORS) {
    const r = await ask(m, p, /^\/api\//.test(p) ? hiddenIdx : undefined);
    const wrong = [r.status === st ? '' : `status ${r.status}`, (what.startsWith('{') ? r.body === what : r.body.includes(what)) ? '' : 'not the expected page or JSON',
      what.startsWith('{') || /<code>[0-9a-f]{32}<\/code>/.test(r.body) ? '' : 'no TRACE', /nginx/i.test(r.body) ? 'says nginx' : '',
      r.headers['cache-control'] === 'no-store' ? '' : `Cache-Control ${r.headers['cache-control']}`].filter(Boolean);
    if (challenged(r)) { pages += 1; fail(`${m} ${p}: Cloudflare challenge, not checked`); } else if (wrong.length) { pages += 1; fail(`${m} ${p}: ${wrong.join(', ')}`); }
  }
  let jsd = 0;
  for (const [p, words] of ECHO) {
    const r = await ask('GET', p);
    const body = r.body.replace(CF_JSD, '');
    if (body !== r.body) jsd += 1;
    const back = words.filter((w) => body.toLowerCase().includes(w.toLowerCase()));
    if (challenged(r)) { pages += 1; fail(`GET ${p}: Cloudflare challenge, not checked`); } else if (!page404(r) || back.length) { pages += 1; fail(`GET ${p}: ${said(r)}${back.length ? `, says back ${back.join(' ')}` : ''}`); }
  }
  if (!pages) log(`OK    error pages: ${ERRORS.length + ECHO.length} answers, each the right page or JSON, a TRACE, no-store, nothing of the address said back`);
  if (jsd) log(`NOTE  ${jsd} of the pages carry Cloudflare's JavaScript detections script (/cdn-cgi/challenge-platform/): put in on the way, not from the address; the site's CSP keeps it from running`);
  let missing = 0;
  /** @type {Set<number>} */
  const statuses = new Set();
  for (const [m, p] of KINDS) {
    const r = await ask(m, p);
    statuses.add(r.status);
    const sts = r.headers['strict-transport-security'];
    const wrong = [sts === HSTS ? '' : `Strict-Transport-Security ${sts === undefined ? 'missing' : JSON.stringify(sts)}`,
      r.headers['content-security-policy'] ? '' : 'no Content-Security-Policy', r.headers['x-content-type-options'] === 'nosniff' ? '' : 'no nosniff',
      r.headers['x-robots-tag'] === ROBOTS ? '' : `X-Robots-Tag ${r.headers['x-robots-tag'] === undefined ? 'missing' : JSON.stringify(r.headers['x-robots-tag'])}`,
      r.status < 400 || r.headers['cache-control'] === 'no-store' ? '' : `error kept: Cache-Control ${r.headers['cache-control']}`].filter(Boolean);
    if (challenged(r) || !r.status) { missing += 1; fail(`${m} ${p}: ${said(r)}, headers not checked`); } else if (wrong.length) { missing += 1; fail(`${m} ${p} (${said(r)}): ${wrong.join(', ')}`); }
  }
  if (!missing) log(`OK    headers: ${KINDS.length} kinds of answer (status ${[...statuses].sort().join(', ')}), each with HSTS "${HSTS}" once, the CSP, nosniff and X-Robots-Tag "${ROBOTS}" once; errors no-store`);
  let old = 0;
  for (const p of IN_PLACE) {
    const r = await ask('GET', p);
    const got = r.headers['cache-control'];
    if (challenged(r)) { old += 1; fail(`GET ${p}: Cloudflare challenge, not checked`); } else if (r.status !== 200 || got !== FRESH) { old += 1; fail(`GET ${p}: ${said(r)}, Cache-Control ${JSON.stringify(got)} instead of "${FRESH}": after an update a browser could keep the old file`); }
  }
  if (!old) log(`OK    files that change in place: ${IN_PLACE.length}, each "${FRESH}"`);
  return { made: n, run, hiddenIdx, openIdx };
}

/**
 * Which of a run's requests PocketBase logged, and as what (its request log, auxiliary.db): read
 * only, waiting for PocketBase's batched writes until every request that should be there is.
 * @param {string} file  auxiliary.db
 * @param {{ run: string, openIdx: number[] }} r
 * @returns {Promise<Map<number, { method: string, url: string }>>} by probe number: the method and URL PocketBase received
 */
export async function reachedPocketBase(file, { run, openIdx }) {
  /** @type {Map<number, { method: string, url: string }>} */
  let seen = new Map();
  for (let i = 0; i < 4; i += 1) {
    await new Promise((res) => setTimeout(res, i ? 8000 : 12000));
    const db = new DatabaseSync(file, { readOnly: true });
    const rows = /** @type {{ data: string }[]} */ (/** @type {unknown} */ (db.prepare('SELECT data FROM _logs WHERE data LIKE ?').all(`%probe=${run}-%`)));
    db.close();
    seen = new Map();
    for (const x of rows) {
      const k = Number(new RegExp(`probe=${run}-(\\d+)`).exec(x.data)?.[1]);
      /** @type {{ method?: unknown, url?: unknown }} */
      let d = {};
      try { d = JSON.parse(x.data); } catch { /* keep the number alone */ }
      if (k) seen.set(k, { method: String(d.method ?? ''), url: String(d.url ?? '') });
    }
    if (openIdx.every((k) => seen.has(k))) break;
  }
  return seen;
}

/**
 * The verdict from PocketBase's log: nothing that must be stopped got there, everything the site
 * needs did. What counts is what PocketBase received: on the way a request can turn into one the
 * site sends (Cloudflare asks the origin with GET for a HEAD of a cacheable file, a photo for one),
 * and nginx is right to let that through; those are listed, not failed.
 * @param {Map<number, { method: string, url: string }>} seen @param {{ hiddenIdx: number[], openIdx: number[] }} r
 * @param {{ fail: (s: string) => void, log: (s: string) => void }} out
 */
export function judgeLog(seen, { hiddenIdx, openIdx }, { fail, log }) {
  const got = hiddenIdx.filter((k) => seen.has(k));
  const changed = got.filter((k) => { const r = seen.get(k); return !!r && siteSends(r.method, r.url); });
  const leaked = got.filter((k) => !changed.includes(k));
  const lost = openIdx.filter((k) => !seen.has(k));
  if (leaked.length) fail(`PocketBase's log has ${leaked.length} request(s) that nginx should have stopped (probe numbers ${leaked.join(', ')})`);
  if (lost.length) fail(`PocketBase's log is missing ${lost.length} request(s) the site needs (probe numbers ${lost.join(', ')}): is this the right auxiliary.db?`);
  if (changed.length) log(`NOTE  ${changed.length} request(s) became one the site sends on the way and got there as that (probe ${changed.map((k) => `${k}: ${seen.get(k)?.method} ${seen.get(k)?.url.split('?')[0]}`).join('; ')}): Cloudflare turns a HEAD for a cacheable file into a GET`);
  if (!leaked.length && !lost.length) log(`OK    PocketBase's log: none of the ${hiddenIdx.length} stopped requests got there${changed.length ? ' as sent' : ''}, all ${openIdx.length} the site needs did`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const li = args.indexOf('--logs');
  const logs = li >= 0 ? args.splice(li, 2)[1] : '';
  const base = (args[0] || 'http://192.168.1.10:2077').replace(/\/$/, '');
  /** @type {string[]} */
  const failures = [];
  const out = { fail: (/** @type {string} */ x) => { failures.push(x); console.log(`  FAIL  ${x}`); }, log: (/** @type {string} */ x) => console.log(`  ${x}`) };
  console.log(`nginx, as seen from here (${base}):`);
  const r = await nginxChecks(base, out);
  if (logs) judgeLog(await reachedPocketBase(logs, r), r, out);
  console.log(`${r.made} requests; ${failures.length ? `FAILED: ${failures.length} problem(s)` : 'OK'}`);
  process.exit(failures.length ? 1 : 0);
}
