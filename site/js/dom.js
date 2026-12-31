// DOM building, lookups, media queries and scrolling helpers shared by the page modules.
// The page never parses HTML strings: everything is built with createElement + text nodes.

export const desktop = window.matchMedia('(min-width: 1024px)');
export const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

/** @typedef {Node | string | number | boolean | null | undefined | Child[]} Child */
/** @typedef {Record<string, string | number | boolean | null | undefined | Record<string, string>>} Props */

/**
 * Only https:, tel: and same-site relative URLs may become a link or an image source.
 * Whitespace and control characters are ignored, as browsers do ("java\nscript:").
 * @param {string} url
 */
export function isSafeUrl(url) {
  const s = [...url].filter((ch) => ch.charCodeAt(0) > 0x20 && ch.charCodeAt(0) !== 0x7f).join('');
  if (/^(?:https:|tel:)/i.test(s)) return true;
  // not "//host", nor what browsers read as the same: "/\host" and "\\host"
  return !/^[a-z][a-z\d+.-]*:/i.test(s) && !/^(?:[/\\]{2}|\\)/.test(s);
}

/**
 * Create an HTML element.
 * props: `class`; `style` as { property: value } (set through CSSOM, so the CSP needs no
 * inline-style exception); any other key is an attribute (true → present, false / null /
 * undefined → left out). `href` and `src` must pass isSafeUrl() or are dropped.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Props | null} [props]
 * @param {...Child} children
 * @returns {HTMLElementTagNameMap[K]}
 */
export function h(tag, props = null, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === 'object') {
      if (k === 'style') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
      continue;
    }
    if (k === 'class') { el.className = String(v); continue; }
    if ((k === 'href' || k === 'src') && !isSafeUrl(String(v))) { console.warn(`[trip2077] blocked ${k}: ${v}`); continue; }
    el.setAttribute(k, v === true ? '' : String(v));
  }
  add(el, children);
  return el;
}

/**
 * Append children: nodes, strings and numbers, nested arrays; null / false / true / '' are skipped.
 * @param {ParentNode} parent
 * @param {Child} c
 */
export function add(parent, c) {
  if (c === null || c === undefined || c === false || c === true || c === '') return;
  if (Array.isArray(c)) { for (const x of c) add(parent, x); return; }
  parent.append(typeof c === 'object' ? c : String(c));
}

/**
 * Replace an element's content.
 * @param {Element} el
 * @param {...Child} children
 */
export function fill(el, ...children) {
  el.replaceChildren();
  add(el, children);
}

/**
 * A link to another site: new tab, no opener, no referrer. Anything but https:// is shown as
 * plain text instead of a link.
 * @param {string} href
 * @param {Props | null} props
 * @param {...Child} children
 * @returns {HTMLElement}
 */
export function extLink(href, props, ...children) {
  if (!/^https:\/\//i.test(href)) return h('span', props, ...children);
  return h('a', { ...props, href, target: '_blank', rel: 'noopener noreferrer' }, ...children);
}

/**
 * Required element: throws when nothing matches, so a broken page fails loudly.
 * @param {string} sel
 * @param {ParentNode} [root]
 * @returns {HTMLElement}
 */
export function $(sel, root = document) {
  const el = root.querySelector(sel);
  if (!(el instanceof HTMLElement)) throw new Error(`missing element: ${sel}`);
  return el;
}

/**
 * Optional element.
 * @param {string} sel
 * @param {ParentNode} [root]
 * @returns {HTMLElement | null}
 */
export function $opt(sel, root = document) {
  const el = root.querySelector(sel);
  return el instanceof HTMLElement ? el : null;
}

/**
 * @param {string} sel
 * @param {ParentNode} [root]
 * @returns {HTMLElement[]}
 */
export function $$(sel, root = document) {
  return [...root.querySelectorAll(sel)].filter((el) => el instanceof HTMLElement);
}

/**
 * The element matching `sel` that an event happened in, if any.
 * @param {Event} e
 * @param {string} sel
 * @returns {HTMLElement | null}
 */
export function closest(e, sel) {
  const t = e.target;
  if (!(t instanceof Element)) return null;
  const el = t.closest(sel);
  return el instanceof HTMLElement ? el : null;
}

/**
 * Fade the edge of a horizontal strip that has more to scroll (classes more-left / more-right).
 * @param {HTMLElement} strip
 */
export function scrollHints(strip) {
  const update = () => {
    strip.classList.toggle('more-left', strip.scrollLeft > 4);
    strip.classList.toggle('more-right', strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 4);
  };
  strip.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  requestAnimationFrame(update);
}

/** Width of the fade at a strip's edge (.more-left / .more-right) and of its scroll-padding-inline. */
const STRIP_FADE = 44;

/**
 * Scroll a horizontal strip so `el` is fully visible, clear of the fades at its edges, without
 * moving the page vertically. It lands on the strip's snap position for `el` (start, past the
 * scroll-padding), so scroll snapping does not move it again. It reads the layout: call it
 * before changing the page in the same task, or after the frame (afterPaint), not right after
 * a change, or the browser has to lay the page out again just for this.
 * @param {HTMLElement | null} strip
 * @param {HTMLElement | null} el
 */
export function revealInStrip(strip, el) {
  if (!strip || !el) return;
  const left = el.offsetLeft - strip.offsetLeft;
  const right = left + el.offsetWidth;
  if (left >= strip.scrollLeft + STRIP_FADE && right <= strip.scrollLeft + strip.clientWidth - STRIP_FADE) return;
  if (left < STRIP_FADE && strip.scrollLeft === 0) return;
  strip.scrollTo({ left: Math.max(0, left - STRIP_FADE), behavior: reduced.matches ? 'auto' : 'smooth' });
}

/**
 * The page's one way to scroll something into view: smooth, unless the visitor asked for
 * reduced motion.
 * @param {Element} el
 * @param {ScrollLogicalPosition} [block]
 */
export function scrollToEl(el, block = 'start') {
  el.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block });
}

/** Bottom edge of the top bar (and of the 目前離線 bar under it): what is above it is hidden. */
export const barBottom = () => {
  const bar = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
  const net = document.getElementById('netAlert');
  return net && !net.hidden ? Math.max(bar, net.getBoundingClientRect().bottom) : bar;
};

/**
 * Resolves once the next frame is on screen. A handler changes what the reader is waiting for
 * first and awaits this before the slower follow-up work (the map, scrolling), so the browser
 * paints the change without waiting for that work. requestAnimationFrame waits for the frame;
 * scheduler.yield() (setTimeout where there is none) steps past its paint.
 * @returns {Promise<void>}
 */
export function afterPaint() {
  return new Promise((resolve) => requestAnimationFrame(() => {
    const sched = /** @type {{ yield?: () => Promise<void> } | undefined} */ (Reflect.get(globalThis, 'scheduler'));
    if (typeof sched?.yield === 'function') sched.yield().then(() => resolve(), () => resolve());
    else setTimeout(resolve, 0);
  }));
}

/** @type {{ stop: () => void } | null} the swap whose scroll is still running */
let holding = null;
/** the latest swap: an earlier one still waiting for its frame does not scroll */
let swapSeq = 0;

/**
 * Replace what `panel` shows, then scroll to `target()` (a page offset worked out on the new
 * content, or null to stay), without the page jumping on the way: the panel keeps at least its
 * old height until that scroll is over. So the browser does not pull the page up when the new
 * content is shorter, and nothing below the panel (on desktop, the bottom of the sticky map's
 * column) moves while the page scrolls. The change shows at once; the target is worked out and
 * the scroll starts after that frame, so nothing here makes the browser lay out the new content
 * early.
 * @param {HTMLElement} panel
 * @param {() => void} change
 * @param {() => number | null} target
 * @param {boolean} [instant]  jump there (a correction after a change that already scrolled)
 */
export function swapInPlace(panel, change, target, instant = false) {
  holding?.stop(); // a swap during the previous one's scroll: keep its height, measured again below
  holding = null;
  panel.style.minHeight = `${Math.ceil(panel.getBoundingClientRect().height)}px`;
  change();
  const seq = ++swapSeq;
  afterPaint().then(() => { if (seq === swapSeq) scrollAfterSwap(panel, target(), instant); });
}

/**
 * The second half of swapInPlace: scroll to `y`, then let the panel take its own height again.
 * @param {HTMLElement} panel
 * @param {number | null} y
 * @param {boolean} instant
 */
function scrollAfterSwap(panel, y, instant) {
  let done = false;
  const stop = () => {
    done = true;
    document.removeEventListener('scrollend', release);
    if (holding?.stop === stop) holding = null;
  };
  const release = () => { if (done) return; stop(); panel.style.minHeight = ''; };
  if (y === null || Math.abs(y - window.scrollY) < 1) { release(); return; }
  if (reduced.matches || instant) {
    window.scrollTo({ top: y, behavior: 'instant' });
    release();
    return;
  }
  window.scrollTo({ top: y, behavior: 'smooth' });
  holding = { stop };
  document.addEventListener('scrollend', release);
  // Without scrollend (or if it never comes): watch the scroll position. A long smooth scroll can
  // take over a second and only starts once the new day is drawn, so no fixed timeout.
  const t0 = performance.now();
  let last = window.scrollY;
  let still = t0;
  let moved = false;
  /** @param {number} now */
  const watch = (now) => {
    if (done) return;
    const cur = window.scrollY;
    if (Math.abs(cur - y) < 1) { release(); return; }
    if (cur !== last) { last = cur; still = now; moved = true; }
    if (now - still > (moved ? 300 : 1000) || now - t0 > 5000) { release(); return; }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

/**
 * Run `change` (which may make things taller or shorter) without moving what the reader is
 * looking at: the first of `items` still visible below the top bar keeps its place on screen.
 * @param {HTMLElement[]} items
 * @param {() => void} change
 */
export function keepAnchor(items, change) {
  const edge = barBottom();
  const anchor = items.find((el) => el.getBoundingClientRect().bottom > edge);
  const before = anchor ? anchor.getBoundingClientRect().top : 0;
  change();
  if (!anchor) return;
  const shift = anchor.getBoundingClientRect().top - before;
  if (Math.abs(shift) > 0.5) window.scrollBy({ top: shift, behavior: 'instant' });
}

/**
 * Bring `el` back under the top bar if its top went out of view (after it got shorter).
 * @param {HTMLElement} el
 */
export function keepTopInView(el) {
  if (el.getBoundingClientRect().top < barBottom()) el.scrollIntoView({ block: 'start', behavior: 'instant' });
}

/**
 * Scroll a timeline row into view and flash it.
 * @param {HTMLElement} li
 * @param {boolean} [scroll]  false: the caller scrolls
 */
export function flashItem(li, scroll = true) {
  if (scroll) scrollToEl(li, 'center');
  li.classList.remove('flash');
  void li.offsetWidth; // restart the animation
  li.classList.add('flash');
  setTimeout(() => li.classList.remove('flash'), 1800);
}
