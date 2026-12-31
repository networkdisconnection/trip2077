// Set a place's position by dragging: the editor folds away, the map shows one draggable
// marker for the place, and 完成 / 取消 end it. (The place form also takes the numbers.)
// The bar appears at once; on phones the map may still be loading (it starts on first view).
import { $, h, scrollToEl } from '../dom.js';
import { mapNav } from '../mapview.js';

/** @typedef {import('../types.js').LngLat} LngLat */
/** @typedef {import('maplibre-gl').Marker} MLMarker */

/** @param {number} n  5 decimals ≈ 1 m */
const round5 = (n) => Math.round(n * 1e5) / 1e5;

/**
 * @param {string} name        shown on the marker and in the bar
 * @param {LngLat | null} start
 * @returns {Promise<LngLat | null>}  null when cancelled
 */
export function pickPosition(name, start) {
  const nav = mapNav();
  if (!nav) return Promise.reject(new Error('地圖還沒準備好'));
  const coords = h('span', { class: 'mp-c' }, '地圖載入中…');
  const done = h('button', { class: 'btn y', type: 'button', disabled: true }, h('span', { class: 'cjk' }, '完成'));
  const cancel = h('button', { class: 'btn', type: 'button' }, h('span', { class: 'cjk' }, '取消'));
  const bar = h('div', { class: 'map-pick', role: 'group', 'aria-label': `調整「${name}」的位置` },
    h('p', null, h('b', null, name), '：拖曳黃色標記到正確位置。', h('br'), coords),
    h('div', { class: 'ed-acts' }, done, cancel));
  $('.map-frame').append(bar);
  document.body.classList.add('map-picking'); // hides the folded editor's button over the map
  scrollToEl($('#map'));
  cancel.focus({ preventScroll: true });
  return new Promise((resolve, reject) => {
    /** @type {MLMarker | null} */
    let marker = null;
    let over = false;
    /** @param {LngLat | null} v */
    const end = (v) => { over = true; marker?.remove(); bar.remove(); document.body.classList.remove('map-picking'); resolve(v); };
    cancel.addEventListener('click', () => end(null));
    done.addEventListener('click', () => {
      if (!marker) return;
      const p = marker.getLngLat();
      end([round5(p.lng), round5(p.lat)]);
    });
    nav.init().then(() => {
      if (over) return;
      const { ml, map } = nav;
      if (!ml || !map) throw new Error('地圖無法使用');
      const c = map.getCenter();
      /** @type {LngLat} */
      const pos = start || [c.lng, c.lat];
      const m = new ml.Marker({ element: h('div', { class: 'mk-edit', 'aria-hidden': 'true' }, h('span', null, name)), draggable: true, anchor: 'bottom' })
        .setLngLat(pos)
        .addTo(map);
      const show = () => {
        const p = m.getLngLat();
        coords.textContent = `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
      };
      show();
      m.on('drag', show);
      marker = m;
      map.flyTo({ center: pos, zoom: Math.max(map.getZoom(), 16), essential: false });
      done.disabled = false;
      done.focus({ preventScroll: true });
    }).catch((err) => {
      if (over) return;
      over = true;
      bar.remove();
      document.body.classList.remove('map-picking');
      reject(err);
    });
  });
}
