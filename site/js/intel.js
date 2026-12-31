// Transit intel: airport transfer table, BTS / MRT / ARL cards and field notes.
import { $, fill, h } from './dom.js';
import { cjk, nw } from './ui.js';
import { SEP, tr } from './i18n.js';

/** @typedef {import('./types.js').Model} Model */
/** @typedef {import('./dom.js').Child} Child */

/**
 * A transit card; `color` drives the accent bar.
 * @param {string} cls
 * @param {string} color
 * @param {string} title
 * @param {...Child} body
 */
const card = (cls, color, title, ...body) => h('div', { class: `sys frame${cls ? ` ${cls}` : ''}`, style: { '--c': color } }, h('h3', null, h('i'), title), ...body);

/** @param {Model} D */
export function renderIntel(D) {
  const I = D.intel;
  fill($('#intel'),
    card('xfer', 'var(--cyan)', 'AIRPORT → HOTEL',
      h('p', null, nw(`${I.airport.title}${SEP}${I.airport.time}`)),
      h('div', { class: 'scroll' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, cjk(tr('方式'))), h('th', null, cjk(tr('上車處'))), h('th', null, cjk(tr('費用'))))),
        h('tbody', null, I.airport.options.map((o) => h('tr', null,
          h('td', null, h('b', null, o.m)),
          h('td', null, o.where, h('br'), h('span', { class: 'approx' }, cjk(o.note))),
          h('td', { class: 'n' }, cjk(o.cost)))))))),
    // one block on wide screens (right of the airport card and the field notes); it does not
    // exist for the layout below that (display: contents), so phones keep the order
    h('div', { class: 'intel-sys' }, I.systems.map((s) => card('', s.color, s.name,
      h('dl', null, s.rows.map(([k, v]) => h('div', null, h('dt', null, cjk(k)), h('dd', null, nw(v))))),
      h('p', null, nw(s.pay))))),
    card('tipbox', 'var(--yellow)', 'FIELD NOTES', h('ul', { class: 'tips' }, I.tips.map((t) => h('li', null, nw(t))))));
}
