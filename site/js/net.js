// Connection state: the 目前離線 bar while the device is offline, and photos that could not load
// while offline (a box saying so, then a new try once the connection is back). The map retries
// on its own when it hears the same `online` event (site/js/map.js, mapview.js).
// Cloudflare's check (an API answer or a file with cf-mitigated: challenge, site/js/api.js and
// the service worker): a bar of its own, 需要通過 Cloudflare 驗證, with a link to verify.html.

import { tr } from './i18n.js';

/** What a photo shows while it cannot load (img-src allows data: in the CSP). */
const OFF_SVG = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">'
  + '<rect width="320" height="180" fill="#12121b"/><rect x=".5" y=".5" width="319" height="179" fill="none" stroke="#3a3f57"/>'
  + `<text x="160" y="97" text-anchor="middle" font-family="sans-serif" font-size="17" fill="#a3a9ba">${tr('離線，連線後載入')}</text></svg>`)}`;

const offline = () => navigator.onLine === false;

/**
 * A photo failed while offline: show the box instead, and remember what to load later.
 * @param {HTMLImageElement} img
 */
function markOff(img) {
  if (img.dataset.offSrc || img.src.startsWith('data:') || !offline()) return;
  img.dataset.offSrc = img.currentSrc || img.src;
  img.dataset.offAlt = img.alt;
  img.alt = img.alt ? tr('{alt}（離線，連線後載入）', { alt: img.alt }) : '';
  img.classList.add('img-off');
  img.src = OFF_SVG;
}

/** Back online: load the photos that failed again. */
function retryPhotos() {
  for (const img of document.querySelectorAll('img[data-off-src]')) {
    if (!(img instanceof HTMLImageElement)) continue;
    const src = img.dataset.offSrc || '';
    img.alt = img.dataset.offAlt || '';
    delete img.dataset.offSrc;
    delete img.dataset.offAlt;
    img.classList.remove('img-off');
    img.src = src;
  }
}

/** The bar under the top bar; the class moves the sticky parts down by its height (--net). */
function update() {
  const off = offline();
  document.documentElement.classList.toggle('offline', off);
  const bar = document.getElementById('netAlert');
  if (bar) bar.hidden = !off;
}

/** Cloudflare wants its check passed: show the bar (until the page is loaded again). */
function challenged() {
  document.documentElement.classList.add('cf-check');
  const bar = document.getElementById('cfAlert');
  if (bar) bar.hidden = false;
}

export function initNet() {
  update();
  document.addEventListener('trip2077:challenge', challenged);
  window.addEventListener('offline', update);
  window.addEventListener('online', () => { update(); retryPhotos(); });
  document.addEventListener('error', (e) => { if (e.target instanceof HTMLImageElement) markOff(e.target); }, true);
}
