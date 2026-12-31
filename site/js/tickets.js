// Boarding passes: masked flight details that decrypt on tap.
import { UI, svgIcon } from './icons.js';
import { $, $$, closest, fill, h, reduced } from './dom.js';
import { classified, cjk, nw } from './ui.js';
import { paren, SEP, tr } from './i18n.js';

/** @typedef {import('./types.js').Model} Model */
/** @typedef {import('./dom.js').Child} Child */

/**
 * Locked look: every letter or digit becomes a fixed-width block, punctuation stays. What the
 * public copy leaves out (█, pb_hooks/lib/public.js) looks the same.
 * @param {string} s
 * @returns {Child[]}
 */
const mask = (s) => [...s].map((ch) => (/[A-Z0-9█]/.test(ch) ? h('span', { class: 'blk' }) : ch));

/**
 * @param {boolean} open
 * @param {boolean} [pub]  the public copy: there is nothing to decrypt
 */
const tagContent = (open, pub = false) => [svgIcon(open && !pub ? UI.unlock : UI.lock), h('span', { class: 'tag-t' }, pub && open ? 'CLASSIFIED' : open ? 'DECRYPTED' : 'ENCRYPTED')];

/**
 * Masked value that decrypts when the ticket opens.
 * @param {string} v
 * @param {string} [cls]
 */
const scr = (v, cls = 'scr') => h('span', { class: cls, 'data-v': v, 'aria-label': tr('已加密') }, mask(v));

/**
 * @param {string} label
 * @param {Child} value
 */
const cell = (label, value) => h('span', null, h('span', { class: 'dt' }, label), value);

/**
 * @param {string} k
 * @param {Child} v
 */
const row = (k, v) => h('div', null, h('dt', null, cjk(k)), h('dd', null, typeof v === 'string' ? nw(v) : v));

/** @param {Model} D */
export function renderTickets(D) {
  const pub = !!D.public;
  fill($('#tickets'), D.flights.map((f) => h('article', { class: `ticket frame ${f.dir}` },
    h('button', { class: 't-face', type: 'button', 'aria-expanded': 'false', 'aria-controls': `tk-${f.dir}`, 'data-ticket': f.dir },
      h('span', { class: 't-head' },
        h('span', { class: 't-label' }, f.label, h('span', { class: 'cjk' }, `${SEP}${f.zh}`)),
        h('span', { class: 't-tag lock' }, tagContent(false))),
      // each ticket its own direction; ⇄ is for the whole trip (top bar, home)
      h('span', { class: 't-route' }, f.from.code, h('span', null, '→'), f.to.code),
      h('span', { class: 't-sub' }, `${f.date} ${f.dow} · ${f.from.code} → ${f.to.code}`),
      h('span', { class: 't-grid' },
        cell('FLIGHT', scr(f.code, 'dd scr')),
        cell(`DEP ${f.from.code}`, scr(f.from.time, 'dd scr')),
        cell(`ARR ${f.to.code}`, h('span', { class: 'dd' }, scr(f.to.time), f.to.plus ? h('sup', null, f.to.plus) : null)))),
    h('dl', { class: 't-details', id: `tk-${f.dir}`, hidden: true },
      pub ? row(tr('航班'), classified()) : [
        row(tr('航空'), `${f.airline}${SEP}${f.dur}`),
        row(tr('出發'), `${f.from.time}${SEP}${f.from.place}`),
        row(tr('抵達'), `${f.to.time}${f.to.plus ? paren(f.to.plus) : ''}${SEP}${f.to.place}`),
        f.details.map(([k, v]) => row(k, v))]),
    h('span', { class: 't-bar', 'aria-hidden': 'true' }))));
  $('#tickets').addEventListener('click', (e) => {
    const face = closest(e, '.t-face');
    const card = face?.closest('.ticket');
    if (!face || !card) return;
    const open = face.getAttribute('aria-expanded') !== 'true';
    face.setAttribute('aria-expanded', String(open));
    $('.t-details', card).hidden = !open;
    const tag = $('.t-tag', card);
    tag.classList.toggle('lock', !open);
    tag.classList.toggle('ok', open && !pub);
    fill(tag, tagContent(open, pub));
    if (pub) return; // the public copy has nothing to decrypt
    $$('.scr', card).forEach((el) => {
      const v = el.dataset.v || '';
      if (open) { el.removeAttribute('aria-label'); scramble(el, v); }
      else { el.setAttribute('aria-label', tr('已加密')); fill(el, mask(v)); }
    });
  });
}

/**
 * Reveal `final` with a short random-glyph animation (instant with reduced motion).
 * @param {HTMLElement} el
 * @param {string} final
 */
function scramble(el, final, dur = 700) {
  if (reduced.matches) { el.textContent = final; return; }
  const glyphs = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&$';
  const t0 = performance.now();
  /** @param {number} now */
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    const keep = Math.floor(final.length * p);
    el.textContent = [...final].map((ch, i) => (i < keep || ch === ':' ? ch : glyphs[Math.floor(Math.random() * glyphs.length)])).join('');
    if (p < 1) requestAnimationFrame(step);
    else el.textContent = final;
  };
  requestAnimationFrame(step);
}
