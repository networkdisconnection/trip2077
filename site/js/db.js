// Database: every place as a card, with category filters and search.
import { CAT_ICON, UI, svgIcon } from './icons.js';
import { $, $$, closest, fill, h } from './dom.js';
import { imgSrc } from './util.js';
import { catChip, cjk, classified, gmapsButton, masked, nw } from './ui.js';
import { visitDates, visitOrder } from './data.js';
import { tr } from './i18n.js';

/** @typedef {import('./types.js').Model} Model */
/** @typedef {import('./types.js').Place} Place */

/** @type {Model} */
let D;
const S = { cat: 'all', q: '' };

/** @param {Model} model */
export function initDB(model) {
  D = model;
  renderFilters();
  render();
  bind();
}

/**
 * Sort key: first visit (day, then time with its ±1 day); places never visited go last.
 * @param {Place} p
 */
function placeOrder(p) {
  const r = p.days[0];
  return r ? visitOrder(r) : Infinity;
}

function renderFilters() {
  const all = Object.values(D.places);
  /** @param {string} c */
  const count = (c) => all.filter((p) => p.cat === c).length;
  fill($('#dbFilters'),
    h('button', { class: 'chip', type: 'button', 'data-cat': 'all', 'aria-pressed': 'true' }, `${tr('全部')} `, h('span', { class: 'n' }, all.length)),
    D.categories.map((c) => h('button', { class: 'chip', type: 'button', 'data-cat': c.id, 'aria-pressed': 'false', style: { '--c': c.color } },
      svgIcon(CAT_ICON[c.id]), `${c.zh} `, h('span', { class: 'n' }, count(c.id)))));
}

/** @param {Place} p */
function card(p) {
  const c = D.cats[p.cat];
  const imgs = p.img || [];
  const days = visitDates(D, p.days, true);
  // the public copy keeps a hotel's city and photos only: no map, no search link
  const hidden = !!D.public && p.cat === 'stay';
  const parent = p.within ? D.places[p.within] : null;
  const sub = [p.zh, parent ? tr('位於 {place}', { place: parent.name }) : p.area].filter(Boolean).join(' · ');
  return h('article', { class: 'dbc frame' },
    h('div', { class: 'dbc-img' }, imgs[0]
      ? [h('img', { src: imgSrc(imgs[0]), alt: p.name, loading: 'lazy', decoding: 'async' }), imgs.length > 1 ? h('span', { class: 'cnt' }, `${imgs.length} PHOTOS`) : null]
      : h('div', { class: 'ph', style: { '--c': c.color } }, svgIcon(CAT_ICON[c.id]), h('span', { class: 'hud' }, `NO IMAGE // ${c.en}`))),
    h('div', { class: 'dbc-body' },
      catChip(D.cats[p.cat] || D.cats.sight),
      h('h3', null, p.name),
      h('p', { class: 'zh' }, sub, p.approx ? tr('・≈ 估計位置') : null),
      p.addr ? h('p', { class: 'addr' }, p.addr) : null,
      days.length ? h('ul', { class: 'dbc-days' }, days.map((v) => h('li', null, cjk(v.date),
        v.ref ? [' ', h('span', { class: 'cjk' }, tr('備選'))] : v.t ? [' ', masked(v.t)] : null))) : null,
      p.cost ? h('p', { class: 'cost' }, cjk(p.cost)) : null,
      p.rec ? h('p', { class: 'rec' }, nw(tr('推薦：{rec}', { rec: p.rec }))) : p.tips?.length ? h('p', { class: 'rec' }, nw(p.tips[0])) : null,
      h('div', { class: 'acts' },
        p.pos ? h('button', { class: 'btn', type: 'button', 'data-dbloc': p.pin }, svgIcon(UI.target), ' ', h('span', { class: 'cjk' }, tr('地圖')))
          : hidden ? h('span', { class: 'approx' }, classified())
            : h('span', { class: 'approx' }, cjk(p.offmap ? tr('在台灣，不在地圖上') : tr('地圖未標點'))),
        hidden ? null : gmapsButton(p))));
}

function render() {
  const q = S.q.trim().toLowerCase();
  const list = Object.values(D.places)
    .filter((p) => S.cat === 'all' || p.cat === S.cat)
    .filter((p) => !q || [p.name, p.zh, p.area, p.rec, p.addr, ...(p.tips || [])].join(' ').toLowerCase().includes(q))
    .sort((a, b) => placeOrder(a) - placeOrder(b) || a.name.localeCompare(b.name));
  fill($('#dbGrid'), list.map(card));
  $('#dbEmpty').hidden = list.length > 0;
  $('#dbCount').textContent = `${list.length} / ${Object.keys(D.places).length} RECORDS`;
}

function bind() {
  $('#dbFilters').addEventListener('click', (e) => {
    const b = closest(e, '.chip');
    if (!b) return;
    S.cat = b.dataset.cat || 'all';
    $$('#dbFilters .chip').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    render();
  });
  const search = $('#dbSearch');
  search.addEventListener('input', () => {
    if (search instanceof HTMLInputElement) S.q = search.value;
    render();
  });
}
