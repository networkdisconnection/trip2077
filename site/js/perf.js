// ?perf: a small panel with this page load's LCP and CLS and the slowest interaction so far (its
// time and what was tapped or typed in), for checking the site on a phone or a small computer without
// developer tools. Loaded only when the address has ?perf (main.js). It only shows the numbers:
// nothing is sent anywhere or stored.
import { h } from './dom.js';
import { quote, tr } from './i18n.js';

/** @typedef {PerformanceEntry & { element?: Element | null, url?: string }} LcpEntry */
/** @typedef {PerformanceEntry & { value: number, hadRecentInput: boolean }} ShiftEntry */
/** @typedef {PerformanceEventTiming & { interactionId?: number }} EventEntry */

const S = {
  /** @type {{ t: number, what: string } | null} */
  lcp: null,
  cls: 0,
  /** the layout-shift session window being added up: [start, last, sum] */
  win: [0, 0, 0],
  /** @type {Map<number, { d: number, type: string, what: string }>} slowest entry per interaction */
  ia: new Map(),
  raf: 0,
};

/**
 * "button#tab-3.dtab 「02TUET21」": enough to tell which control it was.
 * @param {Node | null | undefined} node  the event's target
 */
function describe(node) {
  if (!(node instanceof Element)) return tr('（已不在頁面上）');
  // the control the tap or key was for (a tap on a tab's date lands on the <b> inside it)
  const el = node.closest('button, a, input, select, textarea, summary, [role="tab"]') || node;
  const id = el.id ? `#${el.id}` : '';
  const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
  const text = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 24);
  return `${el.tagName.toLowerCase()}${id}${cls}${text ? ` ${quote(text)}` : ''}`;
}

const panel = h('aside', { class: 'perf-panel hud', 'aria-label': tr('效能量測（?perf）') });

function render() {
  S.raf = 0;
  let worst = null;
  for (const x of S.ia.values()) if (!worst || x.d > worst.d) worst = x;
  const ms = (/** @type {number} */ v) => `${Math.round(v)} ms`;
  panel.replaceChildren(
    h('p', null, h('b', null, 'LCP '), S.lcp ? `${ms(S.lcp.t)} · ${S.lcp.what}` : '—'),
    h('p', null, h('b', null, 'CLS '), S.cls.toFixed(4)),
    h('p', null, h('b', null, 'INP '), worst ? `${ms(worst.d)} · ${worst.type} · ${worst.what}` : tr('還沒有互動'), S.ia.size ? tr(' （{n} 次）', { n: S.ia.size }) : ''),
    h('p', { class: 'perf-note' }, tr('只顯示在這個畫面，不送出、不儲存')));
}

const update = () => { if (!S.raf) S.raf = requestAnimationFrame(render); };

/**
 * @param {string} type
 * @param {(entries: PerformanceEntry[]) => void} fn
 * @param {Record<string, unknown>} [extra]
 */
function observe(type, fn, extra = {}) {
  try {
    new PerformanceObserver((list) => { fn(list.getEntries()); update(); }).observe({ type, buffered: true, ...extra });
  } catch { /* this browser does not report it */ }
}

export function initPerf() {
  document.body.append(panel);
  render();
  observe('largest-contentful-paint', (list) => {
    const e = /** @type {LcpEntry} */ (list[list.length - 1]);
    S.lcp = { t: e.startTime, what: e.element ? describe(e.element) : (e.url || '').replace(location.origin, '') };
  });
  // CLS as the browsers report it: the largest sum of shifts in a window (gaps under 1 s, at most 5 s), none right after input
  observe('layout-shift', (list) => {
    for (const e of /** @type {ShiftEntry[]} */ (list)) {
      if (e.hadRecentInput) continue;
      const [start, last, sum] = S.win;
      S.win = sum && e.startTime - last < 1000 && e.startTime - start < 5000 ? [start, e.startTime, sum + e.value] : [e.startTime, e.startTime, e.value];
      S.cls = Math.max(S.cls, S.win[2]);
    }
  });
  // interactions: the slowest event of each one, from the input to the next frame on screen
  observe('event', (list) => {
    for (const e of /** @type {EventEntry[]} */ (list)) {
      if (!e.interactionId) continue;
      const cur = S.ia.get(e.interactionId);
      if (!cur || e.duration > cur.d) S.ia.set(e.interactionId, { d: e.duration, type: e.name, what: describe(e.target) });
    }
  }, { durationThreshold: 16 });
}
