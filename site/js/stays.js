// Safehouses: one card per hotel.
import { CAT_ICON, UI, svgIcon } from './icons.js';
import { $, fill, h } from './dom.js';
import { classified, gmapsButton, nw, telLink } from './ui.js';
import { imgSrc } from './util.js';
import { SEP, tr } from './i18n.js';

/** @typedef {import('./types.js').Model} Model */

/**
 * @param {string} k
 * @param {string} v
 */
const kv = (k, v) => h('div', null, h('dt', null, k), h('dd', null, v));

/** @param {Model} D */
export function renderStays(D) {
  fill($('#stays'), D.stays.map((id) => {
    const p = D.places[id];
    const s = D.stayInfo[id];
    return h('article', { class: 'stay frame' },
      h('div', { class: 'stay-img' },
        p.img?.[0]
          ? h('img', { src: imgSrc(p.img[0]), alt: p.name, loading: 'lazy', decoding: 'async' })
          : h('div', { class: 'ph', style: { '--c': D.cats.stay?.color || 'var(--dim)' } }, svgIcon(CAT_ICON.stay)),
        h('span', { class: 'hud' }, `${D.cities[s.city].en} // SAFEHOUSE`),
        h('span', { class: 'nights' }, s.nights, h('small', null, ' NIGHTS'))),
      // the public copy keeps a hotel's city, nights and photos only
      D.public ? h('div', { class: 'stay-body' },
        h('h3', null, tr('{city}・{n} 晚', { city: D.cities[s.city].zh, n: s.nights })),
        h('p', { class: 'stay-classified' }, classified()))
      : h('div', { class: 'stay-body' },
        h('h3', null, p.name),
        h('p', { class: 'zh' }, `${p.zh}${SEP}${s.dates}`),
        h('dl', { class: 'kv' }, kv('CHECK-IN', s.checkin), kv('CHECK-OUT', s.checkout), kv('ROOM', s.room), kv('BREAKFAST', s.breakfast)),
        h('ul', { class: 'tags' }, s.facilities.map((f) => h('li', null, f))),
        h('ul', { class: 'bullets' }, s.notes.map((n) => h('li', null, nw(n)))),
        h('p', { class: 'addr' }, p.addr, p.phone ? [h('br'), telLink(p.phone)] : null, p.approx ? tr(' ・ 地圖位置為估計') : null),
        h('div', { class: 'acts' },
          h('button', { class: 'btn', type: 'button', 'data-dbloc': p.id }, svgIcon(UI.target), ' ', h('span', { class: 'cjk' }, tr('地圖'))),
          gmapsButton(p))));
  }));
}
