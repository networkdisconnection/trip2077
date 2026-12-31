// Small pieces of UI used by more than one section.
import { CAT_ICON, UI, svgIcon } from './icons.js';
import { extLink, h } from './dom.js';
import { gmaps } from './util.js';
import { tr } from './i18n.js';

/** @typedef {import('./types.js').Category} Category */
/** @typedef {import('./types.js').RawPlace} RawPlace */
/** @typedef {import('./dom.js').Child} Child */

// Chinese and Thai runs: neither is in the HUD font, and neither should be letter-spaced
const CJK = /[\u0e00-\u0e7f\u3000-\u303f\u30fb\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]+/g;
const QTY = /\d{1,2}:\d{2}[–~-]\d{1,2}:\d{2}|(?:約\s?|ประมาณ\s)?\d[\d.,:]*(?:[–~-]\d[\d.,:]*)?\s?(?:公升|公里|公斤|公分|分鐘|小時|個月|分|秒|晚|天|件|站|號|張|樓|層|人|次|元|฿|THB|TWD|kg|km|cm|ml|นาที|ชั่วโมง|กิโลกรัม|กิโลเมตร|เซนติเมตร|ลิตร|เดือน|วัน|คืน|สถานี|ชิ้น|ตัว|ชุด|ครั้ง|รอบ|เที่ยว)/g;

/**
 * Split `s` into plain text and matches of `re`, wrapping each match in <span class=cls>.
 * @param {string} s
 * @param {RegExp} re   global
 * @param {string} cls
 * @returns {Child[]}
 */
function wrapRuns(s, re, cls) {
  /** @type {Child[]} */
  const out = [];
  let last = 0;
  for (const m of s.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > last) out.push(s.slice(last, i));
    out.push(h('span', { class: cls }, m[0]));
    last = i + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

const MASK = /█+/g; // masked runs in the public copy (pb_hooks/lib/public.js)

/**
 * A masked run drawn like the tickets' ENCRYPTED digits.
 * @param {number} n  characters masked (at most 8 blocks are drawn)
 */
const blocks = (n) => h('span', { class: 'redact', role: 'img', 'aria-label': tr('已遮蔽') },
  Array.from({ length: Math.min(n, 8) }, () => h('span', { class: 'blk' })));

/**
 * Text that may hold the public copy's masks (█): each run is drawn as blocks, the rest goes
 * through `wrap`.
 * @param {string} s
 * @param {(t: string) => Child[]} [wrap]
 * @returns {Child[]}
 */
export function masked(s, wrap = (t) => [t]) {
  if (!s.includes('█')) return wrap(s);
  /** @type {Child[]} */
  const out = [];
  let last = 0;
  for (const m of s.matchAll(MASK)) {
    const i = m.index ?? 0;
    if (i > last) out.push(...wrap(s.slice(last, i)));
    out.push(blocks(m[0].length));
    last = i + m[0].length;
  }
  if (last < s.length) out.push(...wrap(s.slice(last)));
  return out;
}

/** @param {string | undefined} s */
export const isMasked = (s) => !!s && s.includes('█');

/** "CLASSIFIED // 登入後顯示": what the public copy leaves out. */
export const classified = () => h('span', { class: 'classified hud' }, 'CLASSIFIED // ', h('span', { class: 'cjk' }, tr('登入後顯示')));

/**
 * HUD label with Chinese runs in <span class="cjk">: the HUD font has no Chinese glyphs, and
 * Chinese should not be letter-spaced or smaller than 12 px.
 * @param {string} s
 */
export const cjk = (s) => masked(s, (t) => wrapRuns(t, CJK, 'cjk'));

/**
 * Body text where a number and its unit, or a time range, stay on one line ("1 公升", "05 分",
 * "約 400 ฿", "14:00–15:00").
 * @param {string} s
 */
export const nw = (s) => masked(s, (t) => wrapRuns(t, QTY, 'nw'));

/**
 * Category label with its icon.
 * @param {Category} c
 */
export function catChip(c) {
  return h('span', { class: 'cat', style: { '--c': c.color } }, svgIcon(CAT_ICON[c.id]), h('span', { class: 'cjk' }, c.zh), ` ${c.en}`);
}

/**
 * HH:MM with a +1 / −1 day marker.
 * @param {string | undefined} t
 * @param {number | undefined} dd
 * @returns {Child[]}
 */
export function timeNodes(t, dd) {
  if (!t) return [];
  if (isMasked(t)) return masked(t);
  return [t, dd ? h('sup', { title: dd > 0 ? tr('隔天') : tr('前一天') }, dd > 0 ? '+1' : '−1') : null];
}

/**
 * A day-header time such as "00:20+1".
 * @param {string} s
 * @returns {Child}
 */
export function statTime(s) {
  if (!s) return '—';
  if (isMasked(s)) return masked(s);
  const m = /^(\d\d:\d\d)([+-]1)?$/.exec(s);
  if (!m) return s;
  return timeNodes(m[1], m[2] ? Number(m[2]) : 0);
}

/**
 * "Google Maps ↗" button for a place.
 * @param {RawPlace} p
 */
export function gmapsButton(p) {
  return extLink(gmaps(p.q || p.name), { class: 'btn' }, 'Google Maps ', svgIcon(UI.ext));
}

/**
 * A phone number that never wraps across lines (spaces become no-break spaces; a hyphen
 * before a digit cannot break anyway, Unicode line-breaking rule LB25).
 * @param {string} phone
 */
export const phoneText = (phone) => phone.replace(/ /g, '\u00a0');

/**
 * Phone number as a tel: link.
 * @param {string} phone
 * @param {import('./dom.js').Props | null} [props]
 * @param {...Child} children  link content (defaults to the number)
 */
export function telLink(phone, props = null, ...children) {
  return h('a', { ...props, href: `tel:${phone.replace(/[\s-]/g, '')}` }, ...(children.length ? children : [phoneText(phone)]));
}
