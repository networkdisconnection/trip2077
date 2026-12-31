// Mission log: day tabs, the day panel (header, timeline, budget) and LIVE marking.
import { MODES, UI, svgIcon } from './icons.js';
import { $, $$, $opt, afterPaint, barBottom, closest, extLink, fill, flashItem, h, isSafeUrl, keepAnchor, keepTopInView, revealInStrip, scrollHints, swapInPlace } from './dom.js';
import { fmt, imgSrc, MON, pad2 } from './util.js';
import { itemTime, shortName, tripDayNow } from './data.js';
import { gmapsDir } from './legs.js';
import { routeOf, routeText } from './routes.js';
import { isFoldMap, isInt, K, store } from './store.js';
import { catChip, cjk, classified, gmapsButton, masked, nw, statTime, telLink, timeNodes } from './ui.js';
import { SEP, shortDate, tr } from './i18n.js';

/** @typedef {import('./types.js').Model} Model */
/** @typedef {import('./types.js').Day} Day */
/** @typedef {import('./types.js').Item} Item */
/** @typedef {import('./types.js').StopItem} StopItem */
/** @typedef {import('./types.js').MoveItem} MoveItem */
/** @typedef {import('./types.js').NoteItem} NoteItem */
/** @typedef {import('./types.js').AlertItem} AlertItem */
/** @typedef {import('./types.js').Place} Place */
/** @typedef {import('./dom.js').Child} Child */

/**
 * @typedef {object} LogHooks
 * @property {(day: number) => void} onDayShown                       a day was picked: sync the map
 * @property {(pinId: string, day: number, btn: HTMLElement) => void} onLocate  "地圖" on a timeline card
 * @property {(pinId: string) => void} onHover                        pointer over a timeline row
 */

/** @type {Model} */
let D;
/** @type {LogHooks} */
let hooks;
// autoFold: past items fold by themselves (off while the editor is open)
// tabSeq: the latest tab change, whose strip scroll waits for the frame
const S = { day: 1, liveDay: 0, autoFold: true, tabSeq: 0 };
/**
 * Each day's content in the panel (a <div class="day">), built the first time the day is
 * opened and kept, hidden, while another day shows: switching days only flips `hidden`. The
 * trip data changes only with a page load (the editor reloads after saving), which starts over.
 * @type {Map<number, HTMLElement>}
 */
const built = new Map();
/** while a day is built in the background (prebuild): its photos wait in data-src (photo()) */
let deferPhotos = false;

/**
 * A photo of the log (loading="lazy"). In a day built in the background the address waits in
 * data-src until the day is first shown (showPhotos): an image that gets its src while its day is
 * not on the page yet is fetched at once, lazy or not.
 * @param {Record<string, string>} props  class, src, alt
 */
const photo = (props) => h('img', { ...props, loading: 'lazy', decoding: 'async', ...(deferPhotos ? { src: null, 'data-src': props.src } : {}) });

/** @param {HTMLElement} box  a day just shown: photos waiting in data-src get their src */
function showPhotos(box) {
  for (const img of $$('img[data-src]', box)) {
    const src = img.dataset.src || '';
    delete img.dataset.src;
    if (isSafeUrl(src)) img.setAttribute('src', src);
  }
}

/**
 * @param {Model} model
 * @param {LogHooks} h
 */
export function initLog(model, h) {
  D = model;
  hooks = h;
  const today = tripDayNow(D);
  // the public copy shows no LIVE marking (no badge, no dimming, no folding by the clock)
  S.liveDay = D.public ? 0 : today;
  S.day = today || store.get(K.day, 1, isInt);
  if (!(S.day >= 1 && S.day <= D.days.length)) S.day = 1;
  built.clear();
  fill($('#dayPanel')); // the 載入中 placeholder goes
  renderTabs();
  showDay();
  bind();
  scrollHints($('#dayTabs'));
  prebuild();
}

/**
 * Build the other days while the page is idle, so that opening a day for the first time does not
 * wait for its content to be made and laid out. One day at a time, in two idle moments (make the
 * content; lay it out once out of sight, then hide it), and only when the page is really idle:
 * no deadline that would run them while the reader is busy with the page. They stay hidden until
 * opened.
 */
function prebuild() {
  const left = D.days.map((d) => d.n);
  /** @param {() => void} fn */
  const idle = (fn) => { if ('requestIdleCallback' in window) requestIdleCallback(fn); else setTimeout(fn, 400); };
  const next = () => {
    let n = left.shift();
    while (n !== undefined && built.has(n)) n = left.shift();
    if (n === undefined) return;
    const day = n;
    deferPhotos = true;
    /** @type {HTMLElement} */
    let box;
    try { box = buildDay(D.days[day - 1]); } finally { deferPhotos = false; }
    idle(() => {
      if (!built.has(day)) { // the reader may have opened it meanwhile: that one is kept
        built.set(day, box);
        // laid out once, invisibly, before it is hidden: the browser keeps that layout
        box.classList.add('prerender');
        $('#dayPanel').append(box);
        applyFold(day);
        void box.offsetHeight;
        box.hidden = day !== S.day;
        box.classList.remove('prerender');
      }
      idle(next);
    });
  };
  idle(next);
}

/** The day shown in the log. */
export const currentDay = () => S.day;

/** The content of the day shown. */
const dayBox = () => built.get(S.day) || null;

function renderTabs() {
  fill($('#dayTabs'), D.days.map((d) => h('button', {
    class: `dtab${d.n === S.liveDay ? ' live' : ''}`, role: 'tab', type: 'button', id: `tab-${d.n}`, 'data-day': d.n,
    'aria-selected': String(d.n === S.day), 'aria-controls': 'dayPanel', tabindex: d.n === S.day ? 0 : -1,
  }, h('b', null, d.date.slice(8), h('span', { class: 'dw' }, d.dow)), h('em', null, d.tab))));
}

/** Mark the day shown in the tab strip; scrolling it into the strip waits for the frame. */
export function syncTabs() {
  /** @type {HTMLElement | null} */
  let cur = null;
  for (const b of $$('.dtab')) {
    const on = Number(b.dataset.day) === S.day;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on) cur = b;
  }
  const seq = ++S.tabSeq;
  afterPaint().then(() => { if (seq === S.tabSeq) revealInStrip($('#dayTabs'), cur); });
}

/** @param {string[]} list */
const ul = (list) => h('ul', null, list.map((x) => h('li', null, nw(x))));

/**
 * Detail rows for a place card.
 * @param {Place} p
 * @param {StopItem} [it]
 * @returns {[string, Child][]}
 */
function moreRows(p, it) {
  /** @type {[string, Child][]} */
  const rows = [];
  if (p.addr) rows.push([tr('地址'), p.addr]);
  if (p.phone) rows.push([tr('電話'), telLink(p.phone)]);
  if (p.access?.length) rows.push([tr('怎麼去'), ul(p.access)]);
  if (p.rec) rows.push([tr('推薦'), p.rec]);
  if (p.cost && p.cost !== it?.cost) rows.push([tr('費用'), nw(p.cost)]);
  if (p.tips?.length) rows.push([tr('提醒'), ul(p.tips)]);
  if (p.approx) rows.push([tr('位置'), tr('地圖標點為估計位置')]);
  return rows;
}

/**
 * Time column of a timeline row.
 * @param {string | undefined} t
 * @param {number | undefined} dd
 * @param {string} [blank]  text when there is no time
 */
const timeEl = (t, dd, blank = '') => h('time', { class: t ? '' : 'blank' }, t ? timeNodes(t, dd) : blank);

/**
 * The time column doubles as the row's fold button, so the whole column is the tap target.
 * @param {Item} it
 * @param {HTMLElement} time
 */
const foldButton = (it, time) => h('button', { class: 'tl-fold', type: 'button', 'aria-expanded': 'true', 'aria-controls': `${it.uid}-c`, 'data-fold': it.uid },
  time, h('span', { class: 'chev', 'aria-hidden': 'true' }));

/**
 * Names a row across visits and edits that keep its kind, time and title.
 * @param {Item} it
 */
const foldKey = (it) => `${it.k}|${it.k === 'alert' ? '' : it.t || ''}|${it.h}`;

/** Folding chosen by hand on day n (the day shown unless given). */
const handFold = (n = S.day) => store.get(K.fold, {}, isFoldMap)[String(n)] || {};

/**
 * Remember folding chosen by hand for rows of the day shown (kept per day on this device).
 * @param {Item[]} items
 * @param {'c' | 'e'} v
 */
function saveFold(items, v) {
  const all = { ...store.get(K.fold, {}, isFoldMap) };
  const day = { ...(all[String(S.day)] || {}) };
  for (const it of items) day[foldKey(it)] = v;
  all[String(S.day)] = day;
  store.set(K.fold, all);
}

/**
 * Fold a row to one line (time, icon, name, stay; a ride: mode and from → to) or unfold it.
 * @param {HTMLElement} li
 * @param {Item} it
 * @param {boolean} folded
 */
function setFolded(li, it, folded) {
  li.classList.toggle('folded', folded);
  const b = li.querySelector('.tl-fold');
  if (!b) return;
  b.setAttribute('aria-expanded', String(!folded));
  const what = [it.k === 'alert' ? '' : it.t, it.h].filter(Boolean).join(' ');
  b.setAttribute('aria-label', folded ? tr('展開「{what}」', { what }) : tr('收合「{what}」', { what }));
}

/**
 * Rows of day n (the day shown unless given), with their items.
 * @returns {{ it: Item, li: HTMLElement }[]}
 */
function rows(n = S.day) {
  const out = [];
  for (const it of D.days[n - 1].items) {
    const li = document.getElementById(it.uid);
    if (li) out.push({ it, li });
  }
  return out;
}

/**
 * A freshly drawn day: rows folded by hand are folded, all others start unfolded.
 * @param {number} [n]  the day (the day shown unless given)
 */
function applyFold(n = S.day) {
  const hand = handFold(n);
  for (const { it, li } of rows(n)) setFolded(li, it, hand[foldKey(it)] === 'c');
}

/**
 * @param {Day} day
 * @param {StopItem} it
 * @param {boolean} thumb  show the photo (only on the first card of a place on a day)
 */
function stopItem(day, it, thumb) {
  const p = it.p ? D.places[it.p] : null;
  const catId = it.cat || p?.cat || 'sight';
  const classes = ['tli', 'k-stop'];
  if (it.hq) classes.push('hq');
  if (it.num === 'OFF') classes.push('off');
  if (!p || it.num === 'NA') classes.push('nopin');
  const node = it.num === 'OFF' ? '✈' : it.num && it.num !== 'NA' ? it.num : '·';
  const rows = p ? moreRows(p, it) : [];
  const imgs = p?.img || [];
  const hasMore = rows.length > 0 || imgs.length > 1;
  const acts = [];
  // the public copy keeps a hotel's city and photos only: no map, no search link
  const hidden = !!D.public && p?.cat === 'stay';
  if (p && p.pos) {
    acts.push(h('button', { class: 'btn', type: 'button', 'data-loc': p.pin, 'data-day': day.n, 'data-uid': it.uid, 'aria-label': tr('在地圖上顯示 {n}', { n: it.num || '' }) },
      svgIcon(UI.target), h('span', { class: 'lbl cjk' }, tr('地圖')), it.hq ? 'H' : it.num || ''));
  }
  if (p && !hidden) acts.push(gmapsButton(p));
  if (hasMore) acts.push(h('button', { class: 'btn ghost', type: 'button', 'data-more': `m-${it.uid}`, 'aria-expanded': 'false', 'aria-controls': `m-${it.uid}` }, h('span', { class: 'cjk' }, tr('詳情')), ' +'));
  // Skip the place line when the item title already names the place.
  /** @param {string} s */
  const norm = (s) => s.toLowerCase().replace(/[\s'’・、，,.]/g, '');
  const named = p && (norm(it.h).includes(norm(shortName(p))) || norm(p.name).includes(norm(it.h)));
  const zhUseful = p?.zh && !/[A-Za-z]{3,}/.test(p.zh) && !it.h.includes(p.zh);
  const placeLine = p && (!named || zhUseful)
    ? h('p', { class: 'c-place' }, named ? null : p.name, zhUseful ? h('span', { class: 'zh' }, p.zh) : null) : null;
  let pinNote = '';
  if (hidden) pinNote = '';
  else if (!p) pinNote = tr('地點未定，地圖不標示');
  else if (it.num === 'NA') pinNote = tr('手冊沒有地址，地圖未標點');
  else if (it.num === 'OFF') pinNote = tr('台灣端，不在泰國地圖範圍');
  return h('li', { class: classes.join(' '), id: it.uid, 'data-pin': p?.pin || '' },
    foldButton(it, timeEl(it.t, it.dd, '··:··')),
    h('span', { class: 'node' }, h('i'), h('b', null, node)),
    h('div', { class: 'card frame', id: `${it.uid}-c` },
      h('div', { class: 'c-main' },
        h('div', { class: 'c-top' }, catChip(D.cats[catId] || D.cats.sight), it.stay ? h('span', { class: 'c-stay' }, cjk(tr('停留 {t}', { t: it.stay }))) : null),
        h('h4', null, masked(it.h)),
        placeLine,
        it.d ? h('p', { class: 'c-desc' }, nw(it.d)) : null,
        pinNote ? h('p', { class: 'c-desc approx' }, cjk(pinNote)) : null,
        hidden ? h('p', { class: 'c-desc approx' }, classified()) : null,
        it.cost ? h('p', { class: 'c-cost' }, cjk(it.cost)) : null),
      thumb && imgs[0] ? photo({ class: 'c-thumb', src: imgSrc(imgs[0]), alt: '' }) : null,
      acts.length ? h('div', { class: 'c-act' }, acts) : null,
      hasMore ? h('div', { class: 'c-more', id: `m-${it.uid}`, hidden: true },
        rows.length ? h('dl', null, rows.map(([k, v]) => h('div', null, h('dt', null, cjk(k)), h('dd', null, v)))) : null,
        imgs.length > 1 && p ? h('div', { class: 'c-gallery' }, imgs.map((src, i) => photo({ src: imgSrc(src), alt: tr('{name}（第 {i} 張，共 {n} 張）', { name: p.name, i: i + 1, n: imgs.length }) }))) : null)
        : null));
}

/** @param {MoveItem} it */
function moveItem(it) {
  const m = MODES[it.m] || MODES.WALK;
  const leg = it.leg;
  const nav = leg?.b ? gmapsDir(leg.b.ll, it.m) : null;
  const meta = [it.dur ? cjk(it.dur) : null, it.dur && it.cost ? ' · ' : null, it.cost ? h('b', null, cjk(it.cost)) : null];
  // "GRAB" + "Grab → 飯店" reads twice: drop the mode name from the start of the title
  const lead = it.h.slice(0, m.label.length).toLowerCase() === m.label.toLowerCase() ? it.h.slice(m.label.length).trim() : '';
  const title = lead || it.h;
  return h('li', { class: 'tli k-move', id: it.uid, style: { '--mc': m.color } },
    foldButton(it, timeEl(it.t, it.dd)),
    h('span', { class: 'node' }, h('i')),
    h('div', { class: 'mv', id: `${it.uid}-c` },
      h('span', { class: 'mv-mode' }, svgIcon(m.icon), cjk(m.label)),
      h('span', { class: 'mv-h' }, masked(title)),
      it.dur || it.cost ? h('span', { class: 'mv-meta' }, meta) : null,
      it.d ? h('p', { class: 'mv-d' }, nw(it.d)) : null,
      leg?.key || nav ? h('div', { class: 'mv-ref' },
        h('span', { class: 'mv-ref-t', 'data-key': leg?.key || '' }, refText(it)),
        nav && leg?.b ? extLink(nav, { class: 'btn mv-nav', 'aria-label': tr('用 Google Maps 導航到 {place}', { place: leg.b.name }) }, svgIcon(UI.nav), h('span', { class: 'cjk' }, tr('導航')), ' ', svgIcon(UI.ext)) : null) : null));
}

/**
 * The 參考 line of a move card: the stored route's distance and time (empty until the routes
 * are loaded, and for legs without one). The handbook's own time stays the main one.
 * @param {MoveItem} it
 * @returns {Child[]}
 */
function refText(it) {
  const r = routeOf(it.leg?.key);
  if (!r || !it.leg) return [];
  return [h('b', { class: 'ref-tag' }, tr('參考')), ' ', routeText(r.parts, D.map.rail), it.leg.approx ? h('span', { class: 'ref-approx', title: tr('用開車路線近似') }, tr('近似')) : null];
}

/** The routes came in: fill the 參考 lines of every day built so far. */
function fillRefs() {
  for (const [n, box] of built) {
    for (const el of $$('.mv-ref-t[data-key]', box)) {
      const li = el.closest('.tli');
      const it = li ? D.days[n - 1]?.items.find((x) => x.uid === li.id) : undefined;
      if (it?.k === 'move' && !el.childNodes.length) fill(el, refText(it));
    }
  }
}

/** @param {NoteItem} it */
function noteItem(it) {
  return h('li', { class: 'tli k-note', id: it.uid, 'data-pin': it.p ? D.places[it.p].pin : '' },
    foldButton(it, timeEl(it.t, it.dd)),
    h('span', { class: 'node' }, h('i')),
    h('div', { class: 'nt', id: `${it.uid}-c` }, h('b', null, masked(it.h)), it.d ? h('span', null, nw(it.d)) : null));
}

/** @param {AlertItem} it */
function alertItem(it) {
  return h('li', { class: 'tli k-alert', id: it.uid },
    foldButton(it, h('time', { class: 'blank' })), h('span', { class: 'node' }, h('i')),
    h('div', { class: 'al frame', id: `${it.uid}-c` }, h('p', { class: 'hud' }, '⚠ ALERT'), h('h5', null, masked(it.h)), ul(it.list)));
}

/**
 * @param {Day} day
 * @param {Item} it
 * @param {Set<string>} thumbs  places that already showed their photo on this day
 */
function itemEl(day, it, thumbs) {
  if (it.k === 'stop') {
    const key = it.p ? D.places[it.p].pin : '';
    const first = !thumbs.has(key);
    if (key) thumbs.add(key);
    return stopItem(day, it, first);
  }
  if (it.k === 'move') return moveItem(it);
  if (it.k === 'alert') return alertItem(it);
  return noteItem(it);
}

/**
 * Previous / next day button.
 * @param {Day | undefined} d
 * @param {'prev'|'next'} dir
 */
function dayNavButton(d, dir) {
  if (!d) return h('span');
  const label = [`${shortDate(d.date)} `, cjk(d.tab)];
  return h('button', { class: 'btn', type: 'button', 'data-goday': d.n },
    dir === 'prev' ? [svgIcon(UI.chevL), ' ', label] : [label, ' ', svgIcon(UI.chevR)]);
}

/**
 * Show the day S.day: built the first time, after that only un-hidden. The clock-dependent
 * parts (LIVE dimming and folding, MISSION PROGRESS) are worked out again each time.
 */
function showDay() {
  const panel = $('#dayPanel');
  let box = built.get(S.day);
  if (!box) {
    box = buildDay(D.days[S.day - 1]);
    built.set(S.day, box);
    panel.append(box);
    applyFold();
  }
  for (const [n, el] of built) el.hidden = n !== S.day;
  showPhotos(box);
  panel.setAttribute('aria-labelledby', `tab-${S.day}`);
  markLive();
  showProgress();
}

/**
 * One day's content: header, timeline, budget, previous / next.
 * @param {Day} d
 */
function buildDay(d) {
  const dt = new Date(`${d.date}T00:00:00Z`);
  const w = D.weather[d.city];
  /** @type {[string, Child][]} */
  const stats = [
    [d.outL, statTime(d.out)],
    [d.backL, statTime(d.back)],
    [tr('地點'), pad2(d.count)],
    [tr('預算'), d.budget ? `฿${fmt(d.budget.total)}` : '—'],
  ];
  return h('div', { class: 'day', 'data-day': d.n },
    h('div', { class: 'dayhead frame' },
      h('div', { class: 'dh-bg', 'data-city': d.city, 'aria-hidden': 'true' }),
      h('div', { class: 'dh-date' }, h('b', null, d.date.slice(8)), h('span', null, MON[dt.getUTCMonth()], h('br'), d.dow)),
      h('div', { class: 'dh-main' },
        h('p', { class: 'hud' }, `DAY ${pad2(d.n)} / ${D.days.length} // ${D.cities[d.city].hud || D.cities[d.city].en}`),
        h('h3', null, masked(d.title), d.tag ? h('span', { class: 'dh-tag' }, d.tag) : null),
        h('p', { class: 'dh-route' }, masked(d.route)),
        d.note ? h('p', { class: 'dh-note' }, nw(d.note)) : null),
      h('dl', { class: 'dh-stats' }, stats.map(([k, v]) => h('div', null, h('dt', null, cjk(k)), h('dd', null, v)))),
      d.wx ? h('p', { class: 'dh-wx' },
        h('span', null, h('b', null, `${d.wx.hi}° / ${d.wx.lo}°`)),
        h('span', null, cjk(tr('日落 ')), h('b', null, d.wx.sunset)),
        w ? h('span', null, cjk(w.summary.split(/；|;\s/)[0])) : null) : null,
      h('div', { class: 'progress', role: 'progressbar', 'aria-label': tr('當天已經過的項目'), 'aria-valuemin': 0, 'aria-valuemax': 100, hidden: true },
        h('span')),
      h('p', { class: 'prog-l hud', hidden: true }, h('span', null, 'MISSION PROGRESS'), h('span', { class: 'prog-n' }))),
    d.wx && w ? h('details', { class: 'wear' },
      h('summary', null, h('span', null, tr('穿著建議・{city}', { city: w.label }))),
      ul(w.wear),
      h('p', null, `${w.summary}${SEP}${D.weather.note}`)) : null,
    h('div', { class: 'tl-tools' },
      h('button', { class: 'btn ghost', type: 'button', 'data-foldall': 'c' }, h('span', { class: 'cjk' }, tr('全部收合'))),
      h('button', { class: 'btn ghost', type: 'button', 'data-foldall': 'e' }, h('span', { class: 'cjk' }, tr('全部展開')))),
    h('ol', { class: 'tl' }, (() => { const thumbs = new Set(); return d.items.map((it) => itemEl(d, it, thumbs)); })()),
    d.budget ? h('details', { class: 'budget' },
      h('summary', null, h('span', { class: 'hud' }, 'DAY BUDGET'), h('span', null, tr('當日預算')), h('b', null, `฿${fmt(d.budget.total)}`)),
      h('table', null,
        h('thead', null, h('tr', null, h('th', null, cjk(tr('類別'))), h('th', null, cjk(tr('項目'))), h('th', { class: 'n' }, 'THB'))),
        h('tbody', null, d.budget.rows.map(([c, t, v]) => h('tr', null, h('td', { class: 'c' }, c), h('td', null, masked(t)), h('td', { class: 'n' }, fmt(v)))))),
      d.budget.note ? h('p', null, d.budget.note) : null) : null,
    h('div', { class: 'daynav' }, dayNavButton(D.days[d.n - 2], 'prev'), dayNavButton(D.days[d.n], 'next')));
}

/**
 * MISSION PROGRESS: how much of the day shown is over (its items with a time; days before are
 * full, days after empty). Hidden before departure, and on the public copy (it would say where
 * the trip is right now).
 */
function showProgress() {
  const box = dayBox();
  const bar = box && $opt('.progress', box);
  const label = box && $opt('.prog-l', box);
  if (!bar || !label) return;
  const d = D.days[S.day - 1];
  const now = Date.now();
  const start = Date.parse(D.meta.depart);
  const times = d.items.map((it) => itemTime(d, it)).filter((t) => t !== null);
  const off = !!D.public || !(now >= start) || !times.length;
  bar.hidden = off;
  label.hidden = off;
  if (off) return;
  const over = times.filter((t) => t <= now).length;
  const pct = Math.round((over / times.length) * 100);
  bar.setAttribute('aria-valuenow', String(pct));
  bar.setAttribute('aria-valuetext', tr('{over} / {n} 項已經過', { over, n: times.length }));
  const fillEl = /** @type {HTMLElement} */ (bar.firstElementChild);
  fillEl.style.width = `${pct}%`;
  fill($('.prog-n', label), cjk(tr('已過 {over} / {n} 項 · {pct}%', { over, n: times.length, pct })));
}

/**
 * Dim what is over and mark the next stop (only on today's page, Bangkok time). Rows that are
 * over fold by themselves, unless folded or unfolded by hand, or while the editor is open.
 */
function markLive() {
  const box = dayBox();
  if (!box) return;
  $$('.tli.past, .tli.next', box).forEach((li) => li.classList.remove('past', 'next'));
  /** @type {{ it: Item, li: HTMLElement }[]} */
  const past = [];
  if (S.liveDay && S.liveDay === S.day) {
    const d = D.days[S.day - 1];
    const now = Date.now();
    /** @type {number | null} */
    let lastT = null;
    let nextMarked = false;
    d.items.forEach((it) => {
      const t = itemTime(d, it) ?? lastT;
      lastT = t;
      const li = document.getElementById(it.uid);
      if (!li || t === null) return;
      if (t < now - 15 * 60000) { li.classList.add('past'); past.push({ it, li }); }
      else if (!nextMarked) { li.classList.add('next'); nextMarked = true; }
    });
  }
  // Rows the clock folds carry data-auto-fold. A day stays built after it is shown, so rows the
  // clock folded earlier open again once that no longer holds: another day is LIVE now, or the
  // editor is open. Rows folded or unfolded by hand are left as they are.
  const hand = handFold();
  const auto = S.autoFold ? past.filter(({ it }) => !hand[foldKey(it)]) : [];
  const keep = new Set(auto.map((r) => r.li));
  const all = rows();
  const open = all.filter(({ li }) => li.dataset.autoFold && !keep.has(li));
  const fold = auto.filter(({ li }) => !li.classList.contains('folded'));
  if (!open.length && !fold.length) return;
  keepAnchor(all.map((r) => r.li), () => {
    open.forEach(({ it, li }) => { setFolded(li, it, false); delete li.dataset.autoFold; });
    fold.forEach(({ it, li }) => { setFolded(li, it, true); li.dataset.autoFold = '1'; });
  });
}

/**
 * Re-evaluate "today" (moves the LIVE badge at midnight, clears it once the trip is over)
 * and the dimming on the open day. The day the user is looking at is left alone.
 */
export function refreshLive() {
  if (!D) return; // the countdown can tick before the log is set up
  const live = D.public ? 0 : tripDayNow(D);
  showProgress();
  if (live !== S.liveDay) {
    S.liveDay = live;
    $$('.dtab').forEach((b) => b.classList.toggle('live', Number(b.dataset.day) === live));
  }
  markLive();
}

/**
 * Page offset that brings the day's top (its header) right under the sticky day strip, or null
 * when it is not hidden under or above it (the reader is at the day's start or above it). The
 * line is where the strip sticks (its CSS top plus its height), not where it is now: at the end
 * of a short day the strip has gone up with the section, and the day's start, once there, puts
 * it back under the top bar.
 */
function dayTopTarget() {
  const strip = $('.daytabs-wrap');
  const line = parseFloat(getComputedStyle(strip).top) + strip.getBoundingClientRect().height;
  const dy = $('#dayPanel').getBoundingClientRect().top - line;
  return dy < -1 ? window.scrollY + dy : null;
}

/**
 * Page offset that centres a timeline row between the top bar and the bottom of the screen.
 * @param {string} uid
 */
function rowTarget(uid) {
  const li = document.getElementById(uid);
  if (!li) return null;
  const r = li.getBoundingClientRect();
  return window.scrollY + r.top + r.height / 2 - (barBottom() + window.innerHeight) / 2;
}

/**
 * Unfold a row folded by hand or by the clock (and remember it).
 * @param {string} uid
 */
function unfold(uid) {
  const li = document.getElementById(uid);
  const it = D.days[S.day - 1].items.find((x) => x.uid === uid);
  if (li && it && li.classList.contains('folded')) { setFolded(li, it, false); delete li.dataset.autoFold; saveFold([it], 'e'); }
}

/**
 * Show a day in the log. The panel keeps its height while the page scrolls (swapInPlace), so a
 * shorter day does not pull the page, and with it the sticky map, upwards.
 * @param {number} n
 * @param {{ syncMap?: boolean, rewind?: boolean, row?: string }} [opts]
 *   rewind: if the reader is inside the day (its top hidden under the sticky day strip), the new
 *   day starts right under the strip, at once: the strip stays where it is and the page never
 *   goes back to the MISSION LOG heading; row: open the new day at this row instead (centred)
 */
export function setDay(n, { syncMap = true, rewind = false, row = '' } = {}) {
  n = Math.min(D.days.length, Math.max(1, n));
  const changed = n !== S.day;
  S.day = n;
  store.set(K.day, n);
  if (changed || !built.has(n)) {
    // the day's top does not move with its content: measured before the change, and the page is
    // put there in the same frame as the new day (no scrolling animation, nothing laid out early)
    const top = rewind && !row ? dayTopTarget() : null;
    swapInPlace($('#dayPanel'), () => {
      if (top !== null) window.scrollTo({ top, behavior: 'instant' });
      showDay();
      if (row) unfold(row);
    }, () => (row ? rowTarget(row) : top !== null ? dayTopTarget() : null), !row);
  }
  syncTabs();
  if (syncMap) hooks.onDayShown(n); // the map itself follows after the frame (mapview.js setFilter)
}

/**
 * Open a day and flash one of its timeline rows (popup "日誌" button).
 * @param {number} n
 * @param {string} uid
 * @param {boolean} syncMap
 */
export function gotoItem(n, uid, syncMap) {
  const other = n !== S.day;
  if (other) setDay(n, { syncMap, row: uid });
  else unfold(uid);
  const li = document.getElementById(uid);
  if (li) flashItem(li, !other);
}

/**
 * Flash the first timeline row that belongs to a map pin.
 * @param {string} pinId
 */
export function flashPin(pinId) {
  const box = dayBox();
  const li = box && $$('.tli[data-pin]', box).find((x) => x.dataset.pin === pinId);
  if (li) flashItem(li);
}

function bind() {
  $('#dayTabs').addEventListener('click', (e) => {
    const b = closest(e, '.dtab');
    if (b) setDay(Number(b.dataset.day), { rewind: true });
  });
  $('#dayTabs').addEventListener('keydown', (e) => {
    const n = D.days.length;
    /** @type {Record<string, number>} left / right go round: from the first day left to the last, and back */
    const to = { ArrowRight: (S.day % n) + 1, ArrowLeft: ((S.day + n - 2) % n) + 1, Home: 1, End: n };
    if (!(e.key in to)) return;
    e.preventDefault();
    setDay(to[e.key], { rewind: true });
    $(`#tab-${S.day}`).focus({ preventScroll: true }); // the tab strip is sticky: already on screen
  });
  $('#dayPanel').addEventListener('click', (e) => {
    const fold = closest(e, '[data-fold]');
    if (fold) {
      const li = fold.closest('.tli');
      const it = D.days[S.day - 1].items.find((x) => x.uid === fold.dataset.fold);
      if (!(li instanceof HTMLElement) || !it) return;
      const folded = !li.classList.contains('folded');
      setFolded(li, it, folded);
      delete li.dataset.autoFold; // by hand now, not by the clock
      saveFold([it], folded ? 'c' : 'e');
      keepTopInView(li);
      return;
    }
    const all = closest(e, '[data-foldall]');
    if (all) {
      const folded = all.dataset.foldall === 'c';
      const list = rows();
      keepAnchor(list.map((r) => r.li), () => list.forEach(({ it, li }) => { setFolded(li, it, folded); delete li.dataset.autoFold; }));
      saveFold(list.map((r) => r.it), folded ? 'c' : 'e');
      return;
    }
    const more = closest(e, '[data-more]');
    if (more) {
      const box = document.getElementById(more.dataset.more || '');
      if (!box) return;
      const open = box.hidden;
      box.hidden = !open;
      more.setAttribute('aria-expanded', String(open));
      fill(more, h('span', { class: 'cjk' }, open ? tr('收合') : tr('詳情')), open ? ' –' : ' +');
      return;
    }
    const loc = closest(e, '[data-loc]');
    if (loc) { hooks.onLocate(loc.dataset.loc || '', Number(loc.dataset.day), loc); return; }
    const go = closest(e, '[data-goday]');
    if (go) setDay(Number(go.dataset.goday), { rewind: true });
  });
  // While the editor is open nothing folds by itself, so an item being edited stays open: rows the
  // clock folded open at once, and fold again when the editor closes.
  document.addEventListener('trip2077:editing', (e) => { S.autoFold = !(e instanceof CustomEvent && e.detail === true); markLive(); });
  document.addEventListener('trip2077:routes', fillRefs);
  $('#dayPanel').addEventListener('mouseover', (e) => {
    const li = closest(e, '.tli[data-pin]');
    if (li && li.dataset.pin) hooks.onHover(li.dataset.pin);
  });
}
