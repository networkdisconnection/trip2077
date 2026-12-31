// The service worker (site/sw.js, README 離線): registered only where browsers allow one (the
// public HTTPS address; the LAN address is plain http), and only after the page has loaded and
// gone quiet, so the download of the site's files never competes with the first load.
//
// The first install takes this page over (clients.claim): from then on what the page shows is
// kept. What it showed before that (photos, MapLibre when the map was open, the map's TileJSON and
// glyphs) is asked for once more through the service worker, from the browser's HTTP cache:
// nothing new is downloaded.
// A page taken over by another version than its own (a deploy in between, or a page loaded past
// the service worker) loads again instead: one version per page, never mixed.
//
// Updates: the page asks for a new version when it comes back to the front, when the connection
// is back and every 30 minutes. A new version installs in the background and waits; the bar
// 有新版本 / 重新整理 switches to it and reloads. Other open tabs reload with it, except a tab
// whose editor holds unsaved changes (html.unsaved, site/js/edit/editor.js): it gets the bar.
import { tr } from './i18n.js';
import { $opt, fill, h } from './dom.js';

const OFM = 'https://tiles.openfreemap.org/';
const CHECK_MS = 30 * 60000;
/** The version this page was loaded with (tools/build-sw.mjs stamps index.html). */
const MINE = document.documentElement.dataset.sw || '';

/** Ask again, through the service worker, for the photos, MapLibre and map data this page already loaded. */
function keepWhatWasShown() {
  const lib = (/** @type {string} */ u) => /\/vendor\/maplibre-gl-[\d.]+\/maplibre-gl\.js(?:\?|$)/.test(u);
  const mine = (/** @type {string} */ u) => u.startsWith(`${location.origin}/img/`) || u.startsWith(`${location.origin}/api/files/`) || (u.startsWith(location.origin) && lib(u));
  const urls = new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((u) => mine(u) || u.startsWith(OFM)));
  // MapLibre's worker is not in this page's list: it goes with the code
  for (const u of [...urls]) if (lib(u)) urls.add(u.replace(/maplibre-gl\.js(?:\?.*)?$/, 'maplibre-gl-worker.js'));
  for (const u of urls) fetch(u, { mode: mine(u) ? 'same-origin' : 'cors', credentials: 'same-origin' }).catch(() => {});
}

export function initPwa() {
  const sw = navigator.serviceWorker;
  if (!sw || !window.isSecureContext) return;
  const controlled = Boolean(sw.controller);
  let updating = false;
  /** @type {ServiceWorker | null} */
  let next = null;
  const bar = $opt('#swBar');
  const msg = $opt('#swMsg');
  const btn = $opt('#swReload');
  const showBar = () => {
    if (!bar || !msg) return;
    fill(msg, h('span', { class: 'hud' }, 'UPDATE //'), h('span', { class: 'cjk' }, tr('有新版本')));
    bar.hidden = false;
  };
  // waiting: switch to that version (the page then reloads); already switched: just reload
  btn?.addEventListener('click', () => {
    if (btn instanceof HTMLButtonElement) btn.disabled = true;
    if (next) { updating = true; next.postMessage({ type: 'SKIP_WAITING' }); } else location.reload();
  });
  /** Load the page again for the version now running, unless the editor holds unsaved changes. */
  const reload = () => {
    if (!updating && document.documentElement.classList.contains('unsaved')) { next = null; showBar(); return; }
    location.reload();
  };
  sw.addEventListener('message', (e) => {
    const d = e.data;
    // the service worker met Cloudflare's check (a photo, a file of a new version)
    if (d && d.type === 'cf-challenge') document.dispatchEvent(new CustomEvent('trip2077:challenge'));
    // this page was taken over: by its own version (keep what it showed) or by another one
    if (d && d.type === 'version') { if (d.version === MINE) keepWhatWasShown(); else reload(); }
  });
  sw.startMessages();
  sw.addEventListener('controllerchange', () => {
    // the page ran on a service worker before: a new version took over (this tab or another)
    if (updating || controlled) { reload(); return; }
    // the page came from the network: ask the version that took it over
    sw.controller?.postMessage({ type: 'VERSION' });
  });

  /** @param {ServiceWorkerRegistration} reg */
  const offer = (reg) => {
    if (!reg.waiting || !sw.controller) return; // a first install switches by itself
    next = reg.waiting;
    showBar();
  };

  /** @param {ServiceWorkerRegistration} reg */
  const watch = (reg) => {
    offer(reg);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(reg); });
    });
    const check = () => { reg.update().catch(() => {}); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    window.addEventListener('online', check);
    setInterval(check, CHECK_MS);
  };

  const start = () => { sw.register('/sw.js', { scope: '/', updateViaCache: 'none' }).then(watch, (err) => console.warn('[sw]', err)); };
  const later = () => { if ('requestIdleCallback' in window) requestIdleCallback(start, { timeout: 5000 }); else setTimeout(start, 2000); };
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
}
