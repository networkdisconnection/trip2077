// TRIP2077 service worker (README 離線): once the site has been opened online, it opens without a
// connection too, with the last trip the page kept, and the map and photos already seen. It only
// runs on the public HTTPS address: a service worker needs a secure context, and the LAN address
// is plain http (the site works there as before, online only).
//
// Never touched (B1): /api/ and /_/ (PocketBase), except photos: GET /api/files/… without an
// Authorization header and without a file token; /api/trip/gps (the position) is never answered
// from here at all; /verify.html (the Cloudflare check must reach the network); this file; what is
// there for security researchers and other software (security.txt and the rest of /.well-known/,
// /pgp-key.txt, /security-policy, /favicon.ico): never answered, kept or precached. Opening a page
// is answered from here for the home page only (/, with any query).
// Other sites are left alone, except tiles.openfreemap.org (the map). API answers are never
// stored: the trip's offline copy is the page's own (localStorage, cleared on log-out).
//
// Caches (B2):
//   the site itself  PRECACHE below, downloaded at install and checked file by file against its
//                    SHA-256 (index.html by its version stamp, data-sw on <html>: an HTML page
//                    can be changed on the way, e.g. a script a proxy adds); every page load (any
//                    query, e.g. ?perf) gets index.html and all its files from this one version,
//                    never mixed with another
//   MapLibre         its code and worker, kept the first time the map loads (the map is not
//                    every visit's: about 440 KB a first visit does not need); the path names the
//                    version, at most MAX_LIB files, the oldest go first; a version that brings
//                    another MapLibre deletes the older one's files when it takes over (staleLib)
//   map data         what the map asked OpenFreeMap for: TileJSON, glyphs and sprite kept
//                    stale-while-revalidate; tiles (their URLs name the data version, so they never
//                    change) kept as they are, at most MAX_TILES, the oldest go first
//   photos           images under /img/ (place photos, the home backgrounds) and uploaded photos
//                    (/api/files/), once shown; at most MAX_PHOTOS
// Only 200 answers with the expected content type are kept, never a Cloudflare challenge.
//
// Cloudflare (B4): an answer with cf-mitigated: challenge is never kept, and the open pages are
// told so they can offer verify.html (which this worker never answers).
//
// Updates (B3): a new version installs in the background and then waits; the page offers
// 有新版本 / 重新整理, and only that click (SKIP_WAITING) switches. Activating deletes the older
// versions' copies of the site (trip2077-shell-*) and any cache this version no longer uses; the
// runtime caches (RUNTIME: tiles, photos, MapLibre, TileJSON and glyphs) are kept across versions,
// each within its own limit, so what was seen stays there offline after an update.
/// <reference lib="webworker" />

const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));
const OFM = 'https://tiles.openfreemap.org';

// <precache> written by tools/build-sw.mjs (npm run build:sw): do not edit by hand
const VERSION = '808aba808917';
/** @type {[string, string][]} path, SHA-256 */
const PRECACHE = [
  ['/css/editor.css', '0b99098ad3a6d5a875725d7233203720cd037310c9674de6e03568fd01732400'],
  ['/css/gps.css', '5366e2d25898b6313028f0b4ea4ee098541d1d7ce3d3440239b94ba345ff23b9'],
  ['/css/plan.css', '6b86c6df1abc6afb54f494fbec746a150c408bc3126a02f0c9dd2e4e69eae583'],
  ['/css/style.css', 'ccbdc7caeba8f00fb703c3bf4b0dcfd9ad83b6c21f1cac4591455e2f1c8df600'],
  ['/data/credits.json', 'eafbd3aac75af3e8bfd92369c06c49323a087a78599d6a46a5e55dca2f027066'],
  ['/data/i18n-th.json', '8df87fe68ac39acf13dd98a396b20c1960ffacef6bb93c33e4bf508ddc231b9c'],
  ['/data/transit.json', 'fda69440d2af7a1307830b2ba6d62b0e10e6fffea8bdee2be8001ce58bbc2158'],
  ['/favicon.svg', 'c4d7642c559bc7c71a698825050daee89f5744c6550217ca97ed1352fb61ccc3'],
  ['/icons/apple-touch-icon.png', '1d1a7010a01a53dd17ca2882986f0137e5584c710abd442f4c80bdddcc510aac'],
  ['/icons/icon-192.png', '595b47326c1714cad50922d3c3f39174cc7e6667b4a310cc1b00e7a9dc17cc54'],
  ['/icons/icon-512.png', '9aa333f11e645546f203b88734cb12a40f3617290a99268940ca592bcba401ca'],
  ['/icons/maskable-192.png', '4cbd4cd43695f91a717d0ef70a8cc3b390c8481b18c2498e2f7691eab26ba433'],
  ['/icons/maskable-512.png', '3bfdae551b707ab825ce22f49854cde0b544b9be8090a5342f3155c1fec5b045'],
  ['/', '3e9c30024554e183acb9718bb4e3ad00b77dd8408ea1edee6ee1a318760ee9c0'],
  ['/js/account.js', '00d42d797d804845523891178c595a8fea9ac9a82862b8408bf7c69ebf0c9322'],
  ['/js/api.js', 'a3fde6b8a7ee1a6775a0c201a3fdf68a5c36ffb1dee11286e929d4b5b204cd12'],
  ['/js/check.js', '4edb358aac5e3507ea566d0e4a7e4f9da57efec4357186a9f22e33076448da0b'],
  ['/js/config.js', '70a11f541d7fc4bfc9de7e4e4bec2dd94705ac7cbdfb3a73c2999cec0de36bfc'],
  ['/js/credits.js', 'a2f50d3189adf23c40675dec84d7ffb17bbe034967315ef89b7ee52ab81e435e'],
  ['/js/data.js', 'c2aec0d3d9eceb8e009e4f42d69401c8afccb333b7dab34b64980e12654e8792'],
  ['/js/db.js', '12e72bd8d29536b8e0fc0697684671dfca620c1ca7f90f4f3e7ecb646cda1c13'],
  ['/js/derive.js', '0c85527661a063d689ce018cfb333f4dbe61529e9e124178f95ae2d1f69e6d68'],
  ['/js/dom.js', '22b05bfe525a5d971aa04c74b4798ebd9f4e251ef8ef08c84b38ea545bbca561'],
  ['/js/edit/editor.js', 'a2e870ecc7032e68487c07174e53d5ddb1b48dce299fc19af9b3cfe2cfe6a65e'],
  ['/js/edit/fields.js', '048b5e8354399cab171e59347e4de50410ff9f2e7ef744ed8d56e2e3377e6c44'],
  ['/js/edit/login.js', '12d5d187616d5bb9cd9df7e424de8becbce2f7b134bb91cf9b17eb4c84ac29bc'],
  ['/js/edit/mappick.js', '5005074df80a682332729227fc64224264c4c5a82986912048925a30bc7aee47'],
  ['/js/edit/panels.js', '17a4f20e025048e463170f1e71fea75f6b7f7dd30c70d914aeae8574f992aa3a'],
  ['/js/edit/photos.js', '441d12a9ef31b525f381c60e85beeaf73170833d745c79bffca2415661281640'],
  ['/js/edit/ui.js', 'd0af28bf8d0ca11312fbc014c7e3d4ba17d5ea5266107f223157ecb2089f0f48'],
  ['/js/foot.js', '727c3ff18f3091638dfd811c0e7e73039268382b00a9f5b17f11cb444eb8b9cc'],
  ['/js/geo.js', '4f1737897bc514003ae4a28a45378445b6497898e9d54ba94e9b27725c960b37'],
  ['/js/gps.js', '29e11a7c06bd157184d962281798342c4b35975676f70b9f54d39f20fa2e0808'],
  ['/js/hero.js', '550915785aed5b1037653c54d8e410b1ba6ac368b76dc0a45fdeb3c194c27ff3'],
  ['/js/i18n-th.js', '3b6a0c32902d62c83bc3fab8f99d8cba7d9434154cdbad577cecd2eec5d414ae'],
  ['/js/i18n.js', '041583a79cf62bc13221b44dabb820c6bb3ed4806aa57a3cb313d9aae5722b6d'],
  ['/js/icons.js', '88965c46a04dbaa48cce2d496d4cde0ecab813ab706a76c0cf8134382639aa63'],
  ['/js/intel.js', '6dd9e0eeecfbcd62764839e7f7ff608c852424f31b9c0b4130080c6119649b1f'],
  ['/js/lang.js', '2615074223d47dbe10480f9558be28f1318f43c3156d5c43bbc01a6a614c67ff'],
  ['/js/legs.js', 'da76d0730124735a566dd85916bbe6a064e52d1bd41b0104628afe114887705c'],
  ['/js/log.js', 'b046591dcd02b4ab7f4a51e2294f87c3f17aed1b864acf33b23435ae1ed30c04'],
  ['/js/main.js', 'd10448e5735739b5a95e5153d5addc79a54d27328fd79e81964613026c05a96f'],
  ['/js/map.js', 'e3e97c11cbdc13d76972844535ca63c206b9b92cefed27b85686590212eb6931'],
  ['/js/mapview.js', '21132d9d6391ec2ef2d4e73fa8a364887c9433cb829c31b73877db78d1248aec'],
  ['/js/net.js', '0e32362897bd901cab9cb41799d9a8b63c87c7f70f9ab1efc44fdb229e0e5ae5'],
  ['/js/perf.js', '9c1659e820f0201b866c53541cfb7344abe9b03aa20a697cd1abe64d718cf07a'],
  ['/js/plan.js', 'e7a093a52d70bf8116387141a64e8d6485dc6067f937915f3e9394cae0742ae4'],
  ['/js/pwa.js', 'd190db460f73fa858fb880bae65d6ab502f61e34e1fc9ec41050a7e926f45876'],
  ['/js/routes.js', 'adfcb7557aaffebb1fae32c973ca9b696b793a8e3796dc88c87565cc5593c1d2'],
  ['/js/stations.js', 'f970e473db269cb9512e7aaba973cc4cc0b511aa47cd4b1e52b41efa8f6a229c'],
  ['/js/stays.js', '500dab4c7c71296801620bff589ac76b3ef707ebf16dd6c003cad77ff92cfb66'],
  ['/js/store.js', '4d6da42e303d3b50de4be309d4e5e80f5c1f4d8d6053075e0b1323fdc11d94b7'],
  ['/js/tickets.js', '6742e4d436177b1f39f2585ad9b04198a84acfbca6caeb5fcf374e5b45d54d09'],
  ['/js/todo.js', '6fba09dd521fe09d8bf523e16820fbab10d59942a771b64835d13620476ab28c'],
  ['/js/types.js', 'c31bbeb4c005de7bcdc8d1430386fc9fe5caf8afb77b92fae925828a1fc028f4'],
  ['/js/ui.js', '0daced02af733f97675a99aa59aa1c880215b4e59c1082be7b2001d64fe2e345'],
  ['/js/util.js', '75a0cb70dd20d0ffc0f8d16cc3519a2fd3f3ce87ccdb9c988bc278a59804a676'],
  ['/manifest.webmanifest', 'caa82c82ebbfbeae4aa0cc6f478f02a38c54ed3d49be7139c056f081b6fbb9b3'],
  ['/vendor/fonts/fonts.css', '1179bda7485c9fe5b6df8a6eca1814965fea716e0da0be5f5b46368f9068052c'],
  ['/vendor/fonts/rajdhani-v17/600-latin.woff2', '433a7007e4747a02a790167a6efa2625855f013970ba49b9b739a5d3db8b2601'],
  ['/vendor/fonts/rajdhani-v17/700-latin.woff2', '5b7e4a6f97163c2636724d4de90304fc895653dcfe64c67a7a22f26331ca5c5f'],
  ['/vendor/fonts/share-tech-mono-v16/400-latin.woff2', '41e6b9f297f7d9a2df2aaa274092f76d2f72711a15ca455f7f4f4f92caf16b72'],
  ['/vendor/maplibre-gl-6.19.0/maplibre-gl.css', 'a90798a1953017790e590f7e1bd35ff103a8a4263972cb47290b78adf86f8c20'],
  ['/vendor/trip-validate/validate.js', '13ea5a3e2ea2bd05e3b8f5a3ca2ec4e2cde7232d5ecde7048a619fe96f168ec5'],
];
// </precache>

const SHELL = `trip2077-shell-${VERSION}`;
const MAP_CACHE = 'trip2077-map-v1'; // TileJSON, glyphs, sprite
const TILE_CACHE = 'trip2077-tiles-v1';
const PHOTO_CACHE = 'trip2077-photos-v1';
const LIB_CACHE = 'trip2077-lib-v1'; // MapLibre's code and worker
/** Kept across versions (only their limits trim them): what was seen, not what was shipped. */
const RUNTIME = [MAP_CACHE, TILE_CACHE, PHOTO_CACHE, LIB_CACHE];
const MAX_TILES = 2000;
const MAX_PHOTOS = 100;
const MAX_LIB = 4; // two versions of MapLibre's two files
const LIB = /^\/vendor\/maplibre-gl-[\d.]+\/maplibre-gl(?:-worker)?\.js$/;
const LIB_TYPES = /^(?:application|text)\/javascript\b/;
const PATHS = new Set(PRECACHE.map(([p]) => p));
const MAP_TYPES = /^(?:application\/(?:json|x-protobuf|vnd\.mapbox-vector-tile|octet-stream)|image\/(?:png|webp))\b/;
const PHOTO_TYPES = /^image\//;
// this version's MapLibre folder (its stylesheet is in the precache), e.g. /vendor/maplibre-gl-6.19.0/
const LIB_NOW = (PRECACHE.map(([p]) => /^\/vendor\/maplibre-gl-[\d.]+\//.exec(p)?.[0]).find(Boolean)) || '';
/** Always the network, never kept (the rest of /.well-known/ too): the Cloudflare check, this file, security.txt's companions, favicon.ico. */
const NETWORK = new Set(['/verify.html', '/sw.js', '/security-policy', '/security-policy.html', '/pgp-key.txt', '/favicon.ico']);

/**
 * What the service worker does with a request: 'shell' (the site itself, precached), 'lib'
 * (MapLibre's code, kept once the map loaded it), 'photo' (shown photos), 'map' (OpenFreeMap data
 * the map asked for), or null: the network, untouched.
 * @param {{ url: string, method: string, mode: string, auth: boolean }} req
 * @param {Set<string>} shell  paths of the precached files
 * @returns {'shell' | 'lib' | 'photo' | 'map' | null}
 */
function route(req, shell) {
  if (req.method !== 'GET') return null;
  const url = new URL(req.url);
  if (url.origin === OFM) return 'map';
  if (url.origin !== sw.location.origin) return null;
  const p = url.pathname;
  if (p === '/api/trip/gps' || p.startsWith('/api/trip/gps/')) return null;
  if (p === '/api' || p.startsWith('/api/')) return p.startsWith('/api/files/') && !req.auth && !url.searchParams.has('token') ? 'photo' : null;
  if (p === '/_' || p.startsWith('/_/') || p.startsWith('/.well-known/') || NETWORK.has(p)) return null;
  // opening a page: the home page only (any query, such as ?perf); every other page is the network's
  if (req.mode === 'navigate') return p === '/' ? 'shell' : null;
  if (shell.has(p)) return 'shell';
  if (LIB.test(p)) return 'lib';
  if (p.startsWith('/img/')) return 'photo';
  return null;
}

/**
 * Cloudflare's check answered instead of the site (B4): never kept; the open pages are told, and
 * show 需要通過 Cloudflare 驗證 with a link to verify.html.
 * @param {Response} res
 */
function challenged(res) {
  if (res.headers.get('cf-mitigated') !== 'challenge') return false;
  // only this site's own check: verify.html cannot pass another site's
  if (new URL(res.url || sw.location.href).origin !== sw.location.origin) return true;
  sw.clients.matchAll({ type: 'window' }).then((list) => { for (const c of list) c.postMessage({ type: 'cf-challenge' }); }).catch(() => {});
  return true;
}

/**
 * Worth keeping: a whole 200 answer of the expected type (no error page, no challenge).
 * @param {Response} res
 * @param {RegExp} types
 */
const storable = (res, types) => !challenged(res) && res.status === 200 && res.type !== 'opaque' && types.test(res.headers.get('content-type') || '');

/** @param {ArrayBuffer} buf */
async function sha256(buf) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Download this version's files into its own cache, each checked against its SHA-256. A file
 * that changed in between (a deploy halfway) fails the install, and a later try starts over
 * with what is already verified.
 */
async function precache() {
  const cache = await caches.open(SHELL);
  const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
  const todo = PRECACHE.filter(([p]) => !have.has(p));
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const [p, hash] = todo[next];
      next += 1;
      const res = await fetch(p, { cache: 'no-cache' });
      if (challenged(res) || res.status !== 200 || res.redirected) throw new Error(`${p}: HTTP ${res.status}`);
      // index.html by its stamp (tools/build-sw.mjs), every other file byte for byte
      const same = p === '/' ? (await res.clone().text()).includes(`data-sw="${VERSION}"`) : (await sha256(await res.clone().arrayBuffer())) === hash;
      if (!same) throw new Error(`${p}: not the file of version ${VERSION}`);
      await cache.put(p, res);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

/** @type {Map<string, number>} */
const puts = new Map();

/**
 * Keep a cache within `max` entries, dropping the oldest (a cache lists its entries in the order
 * they were stored). Checked on the first store after the worker starts, then every 25th.
 * @param {string} name
 * @param {number} max
 */
async function trim(name, max) {
  const n = (puts.get(name) || 0) + 1;
  puts.set(name, n);
  if (n % 25 !== 1) return;
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

/**
 * Answer from `name` when it has the request, else from the network; store what the network
 * gives (when it is worth keeping) without making the page wait for that. revalidate: also ask
 * the network when the cache had it, and store the newer copy (stale-while-revalidate).
 * @param {FetchEvent} event
 * @param {string} name
 * @param {RegExp} types
 * @param {number} max
 * @param {boolean} revalidate
 * @param {string} [key]  what it is kept under (default: the URL)
 */
function cached(event, name, types, max, revalidate, key = event.request.url) {
  const req = event.request;
  const hit = caches.open(name).then((c) => c.match(key));
  /** @type {Promise<unknown>} */
  let stored = Promise.resolve();
  /** @returns {Promise<Response>} */
  const network = () => fetch(req).then((res) => {
    if (storable(res, types)) {
      const copy = res.clone();
      stored = caches.open(name).then((c) => c.put(key, copy)).then(() => trim(name, max));
    }
    return res;
  });
  const answer = hit.then((h) => {
    // neither kept nor reachable: a plain network error for the page (it shows its own 離線 box)
    if (!h) return network().catch(() => Response.error());
    if (revalidate) event.waitUntil(network().then(() => stored).catch(() => undefined));
    return h;
  });
  event.waitUntil(answer.then(() => stored).catch(() => undefined));
  return answer;
}

/**
 * The site itself: always this version's copy (a page load: index.html, whatever its query).
 * @param {Request} req
 */
async function fromShell(req) {
  const p = req.mode === 'navigate' ? '/' : new URL(req.url).pathname;
  const hit = await (await caches.open(SHELL)).match(p);
  if (hit) return hit;
  return fetch(req).then((res) => { challenged(res); return res; }, () => Response.error());
}

/**
 * A MapLibre file of another version than this one's: deleted when this version takes over.
 * @param {string} path
 */
function staleLib(path) {
  return LIB.test(path) && LIB_NOW !== '' && !path.startsWith(LIB_NOW);
}

sw.addEventListener('install', (event) => {
  event.waitUntil(precache());
});

sw.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // this version's site copy and the runtime caches stay; older site copies go. MapLibre was in
    // the site copy before 11/15: move it to its runtime cache first, so an update never takes away
    // the map a phone already had offline
    const keep = new Set([SHELL, ...RUNTIME]);
    const lib = await caches.open(LIB_CACHE);
    for (const k of await caches.keys()) {
      if (!k.startsWith('trip2077-') || keep.has(k)) continue;
      if (k.startsWith('trip2077-shell-')) {
        const old = await caches.open(k);
        for (const req of await old.keys()) {
          const u = new URL(req.url);
          if (!LIB.test(u.pathname) || (await lib.match(u.origin + u.pathname))) continue;
          const res = await old.match(req);
          if (res) await lib.put(u.origin + u.pathname, res);
        }
      }
      await caches.delete(k);
    }
    // a version that brings another MapLibre: the older one's code and worker go (the map loads
    // this version's next time it opens, online)
    for (const req of await lib.keys()) if (staleLib(new URL(req.url).pathname)) await lib.delete(req);
    // the first install also takes over the open page, so what it shows from now on is kept
    await sw.clients.claim();
  })());
});

// the page's 重新整理 (a new version only takes over when asked); which version this is (a page
// the first install took over compares it with its own)
sw.addEventListener('message', (event) => {
  const d = event.data;
  if (d && d.type === 'SKIP_WAITING') sw.skipWaiting();
  if (d && d.type === 'VERSION' && event.source) event.source.postMessage({ type: 'version', version: VERSION });
});

sw.addEventListener('fetch', (event) => {
  const req = event.request;
  const kind = route({ url: req.url, method: req.method, mode: req.mode, auth: req.headers.has('Authorization') }, PATHS);
  if (!kind) return; // the network, as if there were no service worker
  if (kind === 'shell') event.respondWith(fromShell(req));
  // MapLibre (a retry asks with ?retry=N: the same file)
  else if (kind === 'lib') { const u = new URL(req.url); event.respondWith(cached(event, LIB_CACHE, LIB_TYPES, MAX_LIB, false, u.origin + u.pathname)); }
  else if (kind === 'photo') event.respondWith(cached(event, PHOTO_CACHE, PHOTO_TYPES, MAX_PHOTOS, false));
  else if (/\/\d+\/\d+\/\d+\.(?:pbf|mvt)$/.test(new URL(req.url).pathname)) event.respondWith(cached(event, TILE_CACHE, MAP_TYPES, MAX_TILES, false));
  else event.respondWith(cached(event, MAP_CACHE, MAP_TYPES, 200, true));
});
