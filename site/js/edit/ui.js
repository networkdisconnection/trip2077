// Building blocks of the editor: its stylesheet, two-step delete buttons, reorderable lists,
// file download.
import { add, fill, h } from '../dom.js';

/** @typedef {import('../dom.js').Child} Child */

/** Load css/editor.css once (only editors ever need it). */
export function ensureCss() {
  if (document.getElementById('editorCss')) return Promise.resolve();
  const link = h('link', { rel: 'stylesheet', href: 'css/editor.css', id: 'editorCss' });
  return new Promise((resolve) => {
    link.addEventListener('load', () => resolve(undefined));
    link.addEventListener('error', () => { link.remove(); resolve(undefined); }); // the next time tries again
    document.head.append(link);
  });
}

/**
 * A button that asks once more before it acts: the first press turns it into "再按一次確認",
 * which times out after 4 seconds (as the checklist's reset button does).
 * @param {string} label
 * @param {() => void} act
 * @param {{ cls?: string, aria?: string, confirm?: string }} [o]
 */
export function confirmButton(label, act, o = {}) {
  const b = h('button', { class: `btn ${o.cls || 'ghost'}`, type: 'button', 'aria-label': o.aria || null }, label);
  /** @type {ReturnType<typeof setTimeout> | 0} */
  let armed = 0;
  const reset = () => { armed = 0; b.textContent = label; b.classList.remove('warn'); if (o.aria) b.setAttribute('aria-label', o.aria); };
  b.addEventListener('click', () => {
    if (!armed) {
      b.textContent = o.confirm || '再按一次確認';
      b.removeAttribute('aria-label');
      b.classList.add('warn');
      armed = setTimeout(reset, 4000);
      return;
    }
    clearTimeout(armed);
    reset();
    act();
  });
  return b;
}

/**
 * Small icon-like button (↑ ↓) with a spoken label.
 * @param {string} glyph
 * @param {string} aria
 * @param {() => void} act
 * @param {boolean} [disabled]
 */
export function miniButton(glyph, aria, act, disabled = false) {
  const b = h('button', { class: 'btn ghost ed-mini', type: 'button', 'aria-label': aria, title: aria, disabled }, glyph);
  b.addEventListener('click', act);
  return b;
}

/**
 * Move list[i] by d (−1 up, +1 down). Returns whether it moved.
 * @template T
 * @param {T[]} list
 * @param {number} i
 * @param {number} d
 */
export function moveItem(list, i, d) {
  const j = i + d;
  if (j < 0 || j >= list.length) return false;
  [list[i], list[j]] = [list[j], list[i]];
  return true;
}

/** Cards that are open, by the object they edit (survives reordering and re-rendering). */
const openCards = new WeakSet();

/**
 * A list of collapsible cards with up / down / delete. Sorting is by buttons, not dragging.
 * @template {object} T
 * @param {T[]} list
 * @param {{
 *   summary: (x: T, i: number) => Child,
 *   body: (x: T, i: number, refresh: () => void) => Child,
 *   changed: () => void,
 *   rerender: () => void,
 *   name: string,
 * }} o   name: what one entry is called, for the button labels ("項目", "待辦");
 *        body gets `refresh`, which redraws the card's summary line
 */
export function cardList(list, o) {
  return h('ol', { class: 'ed-cards' }, list.map((x, i) => {
    const open = openCards.has(x);
    const bodyId = `card-${Math.random().toString(36).slice(2, 9)}`;
    const toggle = h('button', { class: 'ed-card-toggle', type: 'button', 'aria-expanded': String(open), 'aria-controls': bodyId }, o.summary(x, i));
    const refresh = () => fill(toggle, o.summary(x, i));
    const body = h('div', { class: 'ed-card-body', id: bodyId, hidden: !open }, open ? o.body(x, i, refresh) : null);
    toggle.addEventListener('click', () => {
      const now = body.hidden;
      body.hidden = !now;
      toggle.setAttribute('aria-expanded', String(now));
      if (now) { openCards.add(x); if (!body.firstChild) add(body, o.body(x, i, refresh)); }
      else openCards.delete(x);
    });
    /** @param {number} d */
    const mv = (d) => () => { if (moveItem(list, i, d)) { o.changed(); o.rerender(); } };
    return h('li', { class: 'ed-card' },
      h('div', { class: 'ed-card-head' },
        toggle,
        miniButton('↑', `上移這個${o.name}`, mv(-1), i === 0),
        miniButton('↓', `下移這個${o.name}`, mv(1), i === list.length - 1),
        confirmButton('✕', () => { list.splice(i, 1); o.changed(); o.rerender(); }, { aria: `刪除這個${o.name}`, confirm: '確定刪除' })),
      body);
  }));
}

/**
 * Remember a card as open (e.g. one that was just added).
 * @param {object} x
 */
export const openCard = (x) => { openCards.add(x); };

/**
 * Let the browser save a text file. (A blob: link is built directly: h() only creates links
 * to https:, tel: and the site itself.)
 * @param {string} name
 * @param {string} text
 * @param {string} [type]
 */
export function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** '20261106-0942': local date and time for file names. */
export function fileStamp() {
  const t = new Date();
  /** @param {number} n */
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}`;
}

/**
 * '2026-11-06 01:42:00.123Z' → '11/06 09:42' (this device's time zone)
 * @param {string} pbDate
 */
export function shortTime(pbDate) {
  const t = new Date(pbDate.replace(' ', 'T'));
  if (Number.isNaN(t.getTime())) return pbDate;
  /** @param {number} n */
  const p = (n) => String(n).padStart(2, '0');
  return `${p(t.getMonth() + 1)}/${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
}
