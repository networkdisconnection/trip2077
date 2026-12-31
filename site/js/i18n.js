// Languages (README 語言): Traditional Chinese, and Thai. site/js/lang.js picks the language
// before the page is drawn and sets <html lang>; this module translates what the code writes.
// - The page's own text: tr('中文') looks the Chinese text up in site/js/i18n-th.js (the
//   Chinese is the key; {name} placeholders are filled after the lookup).
// - The trip: translateTrip() swaps every string of the trip for its Thai translation in
//   site/data/i18n-th.json, which holds the public copy's strings only (what any visitor may
//   read; tools/i18n.mjs keeps it in step with seed/trip.json and checks it for private words).
//   The strings only the full trip has (hotels, flights) take their Thai from the trip's own
//   i18n.th, which only editors get. Anything without a translation stays as it is.
// - Punctuation: Thai has no 「・」「」（）《》／＋. What the code joins goes through SEP, paren()
//   and quote() (ESLint checks template literals); the Thai translations use " · ", “ ”, ( ), /
//   and + (npm run i18n checks them).
// The editor stays Chinese: EDIT MODE on the Thai page switches to Chinese first.
import TH_UI from './i18n-th.js';
import { pad2 } from './util.js';

/** @typedef {'zh' | 'th'} Lang */

/** @type {Lang} */
export const LANG = document.documentElement.lang === 'th' ? 'th' : 'zh';
export const TH = LANG === 'th';
/** Between two parts of one line: 「・」 in Chinese, 「 · 」 in Thai. */
export const SEP = TH ? ' · ' : '・';
/**
 * A note in brackets after a value: 「（+1）」 in Chinese, 「 (+1)」 in Thai.
 * @param {string | number} x
 */
export const paren = (x) => (TH ? ` (${x})` : `（${x}）`);
/**
 * Quoted: 「x」 in Chinese, “x” in Thai.
 * @param {string} x
 */
export const quote = (x) => (TH ? `“${x}”` : `「${x}」`);
const KEY = 'trip2077.lang';

/**
 * The page's own text in the page's language.
 * @param {string} zh   the Chinese text (the key)
 * @param {Record<string, string | number>} [vars]  values for {name} placeholders
 */
export function tr(zh, vars) {
  let s = TH ? (Object.hasOwn(TH_UI, zh) ? TH_UI[zh] : zh) : zh;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
  return s;
}

/**
 * The page's own attributes in Thai: index.html writes the Thai beside the Chinese
 * (data-th-label for aria-label, data-th-placeholder); the text itself is in both languages.
 */
export function applyStatic() {
  if (!TH) return;
  for (const el of document.querySelectorAll('[data-th-label]')) el.setAttribute('aria-label', el.getAttribute('data-th-label') || '');
  for (const el of document.querySelectorAll('[data-th-placeholder]')) el.setAttribute('placeholder', el.getAttribute('data-th-placeholder') || '');
}

/** @type {Record<string, string> | null} the trip's translations, loaded in Thai only */
let content = null;

/** @param {unknown} v @returns {v is Record<string, string>} */
const isDict = (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'string');

/**
 * Load the trip's translations (Thai only). Without them (offline before the service worker
 * kept a copy, or a bad file) the trip stays in Chinese and the rest of the page is Thai.
 */
export async function loadContent() {
  if (!TH || content) return;
  try {
    const res = await fetch('data/i18n-th.json');
    if (!res.ok) return;
    const v = await res.json();
    if (isDict(v)) content = v;
  } catch { /* the trip stays in Chinese */ }
}

/**
 * The trip with its strings in the page's language: a copy (the loaded data is left as it is:
 * the editor and the saved copy on this device keep the original). The public copy's Thai comes
 * from site/data/i18n-th.json; the full trip (editors) also carries the Thai of its private
 * strings, hotels and flights, in its own i18n.th, which the public copy never has.
 * @template T
 * @param {T} raw
 * @returns {T}
 */
export function translateTrip(raw) {
  if (!TH) return raw;
  const own = /** @type {{ i18n?: { th?: Record<string, string> } }} */ (raw).i18n?.th;
  /** @type {Record<string, string>} */
  const dict = { ...(content || {}), ...(isDict(own) ? own : {}) };
  /** @param {unknown} v @returns {unknown} */
  const walk = (v) => {
    if (typeof v === 'string') return Object.hasOwn(dict, v) ? dict[v] : v;
    if (Array.isArray(v)) return v.map(walk);
    if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'i18n' ? x : walk(x)]));
    return v;
  };
  return /** @type {T} */ (walk(raw));
}

const WEEK_ZH = ['日', '一', '二', '三', '四', '五', '六'];
const WEEK_TH = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const MONTH_TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/**
 * A date with its weekday, from the date's UTC fields: "01/15（一）", in Thai "15 ม.ค. (จ.)".
 * @param {Date} dt
 */
export function dayLabel(dt) {
  const w = dt.getUTCDay();
  if (TH) return `${dt.getUTCDate()} ${MONTH_TH[dt.getUTCMonth()]} (${WEEK_TH[w]})`;
  return `${pad2(dt.getUTCMonth() + 1)}/${pad2(dt.getUTCDate())}（${WEEK_ZH[w]}）`;
}

/**
 * A trip date by itself: "2030-01-15" → "01/15", in Thai "15 ม.ค.".
 * @param {string} iso
 */
export function shortDate(iso) {
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  return TH ? `${d} ${MONTH_TH[m - 1]}` : `${pad2(m)}/${pad2(d)}`;
}

/**
 * Month and day of a local time: "11/27", in Thai "27 พ.ย.".
 * @param {Date} t
 */
export const monthDayLocal = (t) => (TH ? `${t.getDate()} ${MONTH_TH[t.getMonth()]}` : `${pad2(t.getMonth() + 1)}/${pad2(t.getDate())}`);

/**
 * Switch the page to `lang`: remembered on this device, then the page loads again in it (the
 * page is built once, in one language). Blocked storage: the choice rides on ?lang= instead.
 * @param {Lang} lang
 */
export function setLang(lang) {
  const url = new URL(location.href);
  let saved = false;
  try {
    localStorage.setItem(KEY, lang);
    saved = localStorage.getItem(KEY) === lang;
  } catch { /* blocked storage */ }
  if (saved) {
    url.searchParams.delete('lang');
    history.replaceState(history.state, '', url.href);
    location.reload();
  } else {
    url.searchParams.set('lang', lang);
    location.assign(url.href);
  }
}
