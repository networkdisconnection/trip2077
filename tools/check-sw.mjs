// What the service worker (site/sw.js) may touch, checked against a table of requests: /api/ and
// /_/ never (photos excepted: GET /api/files/… without Authorization or a file token), the
// position (/api/trip/gps) never, /verify.html and the security pages (/.well-known/, the PGP key,
// /security-policy, /favicon.ico) never, nor are they precached, even when a precache lists them;
// opening a page only for the home page (/, any query); the site's own files, MapLibre's code once
// the map loads it, shown photos and OpenFreeMap's map data only. Exit code 1 on any difference.
// Usage: node tools/check-sw.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SITE = 'https://trip.example';
// site/sw.js is a classic worker script: run it with a stand-in `self`; its top-level route()
// becomes a property of the context
const ctx = /** @type {Record<string, any>} */ ({ URL, self: { location: new URL(`${SITE}/sw.js`), registration: { scope: `${SITE}/` }, addEventListener() {} } });
vm.runInNewContext(fs.readFileSync(path.join(root, 'site/sw.js'), 'utf8'), ctx);
const route = /** @type {(req: { url: string, method: string, mode: string, auth: boolean }, shell: Set<string>) => string | null} */ (ctx.route);
// (/favicon.ico and /pgp-key.txt are never precached: listed here to show they stay the network's)
const shell = new Set(['/', '/js/main.js', '/js/map.js', '/css/style.css', '/vendor/maplibre-gl-6.19.0/maplibre-gl.css', '/favicon.ico', '/pgp-key.txt']);

/** [method, url, mode, has Authorization, expected] */
const TABLE = [
  ['GET', '/', 'navigate', false, 'shell'],
  ['GET', '/?perf', 'navigate', false, 'shell'],
  ['GET', '/?a=1&b=2', 'navigate', false, 'shell'],
  ['GET', '/index.html', 'navigate', false, null],
  ['GET', '/js/main.js', 'cors', false, 'shell'],
  ['GET', '/js/map.js?retry=1', 'cors', false, 'shell'],
  ['GET', '/css/style.css', 'no-cors', false, 'shell'],
  ['GET', '/img/pho.webp', 'no-cors', false, 'photo'],
  ['GET', '/vendor/maplibre-gl-6.19.0/maplibre-gl.js', 'cors', false, 'lib'],
  ['GET', '/vendor/maplibre-gl-6.19.0/maplibre-gl.js?retry=1', 'cors', false, 'lib'],
  ['GET', '/vendor/maplibre-gl-6.19.0/maplibre-gl-worker.js', 'same-origin', false, 'lib'],
  ['GET', '/vendor/maplibre-gl-6.19.0/maplibre-gl.css', 'no-cors', false, 'shell'],
  ['GET', '/vendor/maplibre-gl-6.19.0/LICENSE.txt', 'no-cors', false, null],
  ['GET', '/api/files/photos/abc123/photo_x.webp', 'no-cors', false, 'photo'],
  ['GET', '/api/files/photos/abc123/photo_x.webp?thumb=100x100', 'no-cors', false, 'photo'],
  ['GET', '/api/files/photos/abc123/photo_x.webp', 'cors', true, null],
  ['GET', '/api/files/photos/abc123/photo_x.webp?token=t', 'no-cors', false, null],
  ['GET', '/api/trip/gps', 'cors', true, null],
  ['GET', '/api/trip/gps', 'cors', false, null],
  ['GET', '/api/trip/legs', 'cors', false, null],
  ['GET', '/api/trip/legs', 'cors', true, null],
  ['GET', '/api/trip/route?from=a&to=b&mode=WALK', 'cors', true, null],
  ['POST', '/api/trip/route', 'cors', true, null],
  ['POST', '/api/trip/search', 'cors', true, null],
  ['GET', '/api/collections/trip/records/trip2077dataset', 'cors', false, null],
  ['GET', '/api/collections/trip/records/trip2077dataset', 'cors', true, null],
  ['GET', '/api/health', 'cors', false, null],
  ['GET', '/api/realtime', 'cors', false, null],
  ['POST', '/api/collections/editors/auth-with-password', 'cors', false, null],
  ['POST', '/api/collections/photos/records', 'cors', true, null],
  ['PATCH', '/api/collections/trip/records/trip2077dataset', 'cors', true, null],
  ['GET', '/_/', 'navigate', false, null],
  ['GET', '/_/images/logo.svg', 'no-cors', false, null],
  ['GET', '/verify.html', 'navigate', false, null],
  ['GET', '/js/verify.js', 'cors', false, null],
  ['GET', '/css/verify.css', 'no-cors', false, null],
  ['GET', '/security-policy', 'navigate', false, null],
  ['GET', '/security-policy?lang=en', 'navigate', false, null],
  ['GET', '/security-policy', 'cors', false, null],
  ['GET', '/security-policy.html', 'navigate', false, null],
  ['GET', '/css/policy.css', 'no-cors', false, null],
  ['GET', '/.well-known/security.txt', 'navigate', false, null],
  ['GET', '/.well-known/security.txt', 'cors', false, null],
  ['GET', '/.well-known/anything-else', 'no-cors', false, null],
  ['GET', '/pgp-key.txt', 'navigate', false, null],
  ['GET', '/pgp-key.txt', 'cors', false, null],
  ['GET', '/favicon.ico', 'navigate', false, null],
  ['GET', '/favicon.ico', 'no-cors', false, null],
  ['GET', '/sw.js', 'same-origin', false, null],
  ['GET', '/og.png', 'no-cors', false, null],
  ['GET', '/somewhere-else', 'navigate', false, null],
  ['GET', 'https://tiles.openfreemap.org/planet', 'cors', false, 'map'],
  ['GET', 'https://tiles.openfreemap.org/planet/20261101_080013_pt/14/12761/7547.pbf', 'cors', false, 'map'],
  ['GET', 'https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf', 'cors', false, 'map'],
  ['GET', 'https://www.google.com/maps/search/?api=1&query=x', 'navigate', false, null],
  // Cloudflare Turnstile in the log-in dialog (site/js/edit/login.js): its script and frame
  ['GET', 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', 'no-cors', false, null],
  ['GET', 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/if/ov2/av0/rcv/x/0x4AAAAAAexample/dark/fbE/new/normal/auto/', 'navigate', false, null],
  ['GET', 'https://example.com/x.js', 'cors', false, null],
];
let bad = 0;
for (const [method, url, mode, auth, want] of TABLE) {
  const got = route({ url: url.startsWith('/') ? SITE + url : url, method, mode, auth }, shell);
  if (got !== want) { bad += 1; console.error(`ERROR ${method} ${url} (${mode}${auth ? ', Authorization' : ''}): ${got} != ${want}`); }
}
console.log(`service worker routes: ${TABLE.length} requests checked, ${bad} wrong`);

// A version that brings another MapLibre deletes the older one's code and worker when it takes over
const staleLib = /** @type {(p: string) => boolean} */ (ctx.staleLib);
const libNow = (/\/vendor\/maplibre-gl-([\d.]+)\/maplibre-gl\.css/.exec(fs.readFileSync(path.join(root, 'site/sw.js'), 'utf8')) ?? [])[1];
for (const [p, want] of /** @type {[string, boolean][]} */ ([[`/vendor/maplibre-gl-${libNow}/maplibre-gl.js`, false], [`/vendor/maplibre-gl-${libNow}/maplibre-gl-worker.js`, false],
  ['/vendor/maplibre-gl-6.0.0/maplibre-gl.js', true], ['/vendor/maplibre-gl-6.0.0/maplibre-gl-worker.js', true], ['/js/map.js', false]])) {
  if (staleLib(p) !== want) { bad += 1; console.error(`ERROR staleLib(${p}) is ${!want}, not ${want}`); }
}

// Pages that always reach the network, and their files, are never in the real precache
// (tools/build-sw.mjs RULES): the Cloudflare check, and what is there for security researchers
const precached = new Set([...fs.readFileSync(path.join(root, 'site/sw.js'), 'utf8').matchAll(/\['(\/[^']*)', '[0-9a-f]{64}'\]/g)].map((m) => m[1]));
for (const p of ['/verify.html', '/css/verify.css', '/js/verify.js', '/security-policy.html', '/css/policy.css', '/.well-known/security.txt', '/pgp-key.txt', '/favicon.ico', '/css/errors.css', '/errors/404.html', '/errors/api-4xx.json']) {
  if (precached.has(p)) { bad += 1; console.error(`ERROR ${p} is in the precache (site/sw.js)`); }
}
process.exit(bad ? 1 : 0);
