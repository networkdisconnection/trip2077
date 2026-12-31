// Map section: day filters, legend, popups, and the link between the map and the log.
import { NavMap } from './map.js';
import { CAT_ICON, UI, svgIcon } from './icons.js';
import { $, $$, afterPaint, barBottom, closest, desktop, fill, flashItem, h, reduced, revealInStrip, scrollHints, scrollToEl } from './dom.js';
import { pad2 } from './util.js';
import { isBool, K, store } from './store.js';
import { visitDates } from './data.js';
import { catChip, cjk, gmapsButton, masked, nw } from './ui.js';
import { LINES } from './stations.js';
import { shortDate, tr } from './i18n.js';

/** @typedef {import('./types.js').Model} Model */
/** @typedef {import('./types.js').DayFilter} DayFilter */

/**
 * @typedef {object} MapHooks
 * @property {(n: number) => void} onPickDay                               a day filter button
 * @property {(n: number, uid: string, syncMap: boolean) => void} onGoto   popup "日誌" button
 * @property {(pinId: string) => void} onMarker                            marker click (desktop, day view)
 */

/** @type {Model} */
let D;
/** @type {MapHooks} */
let hooks;
/** @type {NavMap | null} */
let nav = null;
/**
 * back: where a 「地圖」 button took the reader from (a timeline card or a database card), for the
 * back button above the map; seq: the latest filter picked; shown: settles once the map has
 * switched to it (that waits for the next frame)
 * @type {{ filter: DayFilter, back: { btn: HTMLElement, db: boolean } | null, seq: number, shown: Promise<void> }}
 */
const S = { filter: 1, back: null, seq: 0, shown: Promise.resolve() };

/**
 * @param {Model} model
 * @param {MapHooks} h
 * @param {number} day  the day the log opens on
 */
export function initMapView(model, h, day) {
  D = model;
  hooks = h;
  S.filter = day;
  renderFilters();
  bind();
  scrollHints($('#mapFilters'));
}

function renderFilters() {
  fill($('#mapFilters'),
    h('button', { class: 'mf', type: 'button', 'data-f': 'all', 'aria-pressed': 'false' }, 'ALL'),
    D.days.map((d) => h('button', { class: 'mf', type: 'button', 'data-f': d.n, 'aria-pressed': 'false', 'aria-label': `${d.date} ${d.tab}` },
      d.date.slice(8), h('small', null, d.dow))));
}

/** @param {DayFilter} f */
function filterLabel(f) {
  if (f === 'all') return `ALL // ${D.allPins.length} WAYPOINTS`;
  const d = D.days[f - 1];
  return `${shortDate(d.date)} ${d.dow} · DAY ${pad2(f)} · ${pad2(d.count)} WAYPOINTS`;
}

/**
 * Pick a filter. The buttons and the note change at once; scrolling the strip and the map's
 * markers, routes and camera follow once that frame and the next are drawn (afterPaint twice):
 * the map's own drawing would otherwise hold up, on a slow GPU, the frame that shows the tap.
 * @param {DayFilter} f
 */
export function setFilter(f) {
  S.filter = f;
  /** @type {HTMLElement | null} */
  let cur = null;
  for (const b of $$('.mf')) {
    const on = b.dataset.f === String(f);
    b.setAttribute('aria-pressed', String(on));
    if (on) cur = b;
  }
  const seq = ++S.seq;
  S.shown = afterPaint().then(afterPaint).then(() => {
    if (seq !== S.seq) return; // a newer pick takes over
    revealInStrip($('#mapFilters'), cur);
    nav?.show(f, filterLabel(f));
  });
  if (f === 'all') {
    fill($('#mapNote'), tr('全部 {n} 個標點，用分類圖示顯示；點圖示看名稱與日期。', { n: D.allPins.length }));
  } else {
    const d = D.days[f - 1];
    const approx = d.pins.some((p) => D.places[p.id].approx);
    const off = d.items.some((it) => it.k === 'stop' && it.num === 'OFF');
    fill($('#mapNote'),
      tr('DAY {day}・{n} 個站點依序編號，{stay}。路線是預先算好的參考（開車黃色、軌道依線色、步行點線），', { day: pad2(f), n: d.count, stay: D.public ? tr('住宿位置登入後才顯示') : tr('紅色 H 是住宿') }),
      h('b', null, tr('標「示意」的黃色弧線算不出路線，只是示意順序。')),
      approx ? tr('部分標點為估計位置。') : null,
      off ? tr('桃園機場在台灣，不在地圖上。') : null);
  }
}

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} [color]
 */
const swatch = (cls, text, color) => h('li', color ? { style: { '--c': color } } : null, h('span', { class: cls }), h('span', null, text));

function renderLegend() {
  fill($('#legend'),
    h('h3', null, `LEGEND // ${tr('圖例')}`),
    h('ul', null, swatch('dm', tr('當日站點（依序編號）')), swatch('dm hq', tr('住宿 H'))),
    h('h3', null, `ROUTE // ${tr('路線（參考）')}`),
    h('ul', null,
      swatch('sw', tr('開車：Grab、計程車'), 'var(--yellow)'),
      swatch('sw approx', tr('近似：巴士、嘟嘟車、雙條車用開車路線代替'), 'var(--yellow)'),
      swatch('sw walk', tr('步行')),
      swatch('sw thick', tr('搭乘的軌道段（依線色）'), 'var(--bts)'),
      swatch('sw arc', tr('示意：算不出路線的段，不是實際路線'))),
    h('p', { class: 'lg-note' }, tr('路線由 FOSSGIS（OSRM）用 OpenStreetMap 算出；即時班次和路況請按交通卡的「導航」開 Google Maps。')),
    h('h3', null, `CATEGORY // ${tr('分類（ALL 模式）')}`),
    h('ul', null, D.categories.map((c) => h('li', { style: { '--c': c.color } }, svgIcon(CAT_ICON[c.id]), h('span', null, `${c.zh} ${c.en}`)))),
    h('h3', null, `RAIL // ${tr('軌道')}`),
    h('ul', null,
      swatch('sw', tr('BTS 空鐵（Sukhumvit／Silom）'), 'var(--bts)'),
      swatch('sw', tr('BTS 金線'), LINES.gold.color),
      swatch('sw', tr('MRT 藍線'), 'var(--mrt)'),
      swatch('sw', tr('MRT 紫線'), LINES.purple.color),
      swatch('sw', tr('MRT 黃線'), LINES.yellow.color),
      swatch('sw', tr('MRT 粉紅線'), LINES.pink.color),
      swatch('sw', tr('ARL 機場快線'), 'var(--arl)'),
      swatch('sw', tr('SRT 紅線（只畫在地圖上，路線規劃不算）'), LINES.darkred.color)),
    h('p', null, tr('紅色立體建築依高度上色；青色線條是道路。')));
}

/**
 * Popup content for a marker.
 * @param {string} pinId
 * @param {DayFilter} filter
 */
function popupContent(pinId, filter) {
  const p = D.places[pinId];
  const subs = Object.values(D.places).filter((x) => x.within === pinId);
  let refs = [...p.days, ...subs.flatMap((s) => s.days)].filter((r) => !r.ref);
  if (filter !== 'all') refs = refs.filter((r) => r.n === filter);
  const when = visitDates(D, refs);
  const goto = refs.find((r) => r.uid);
  return h('div', { class: 'pop' },
    catChip(D.cats[p.cat]),
    h('h4', null, p.name),
    h('p', { class: 'zh' }, p.zh || p.area || '', p.approx ? tr('・≈ 估計位置') : null),
    p.addr ? h('p', { class: 'addr' }, p.addr) : null,
    when.length ? h('p', { class: 'when' }, when.slice(0, 4).map((v, i) => [i ? ' / ' : null, cjk(v.date), v.t ? [' ', masked(v.t)] : null]), when.length > 4 ? ' …' : null) : null,
    subs.length ? h('p', { class: 'cost' }, tr('也在這裡：{list}', { list: subs.map((s) => s.name).join(tr('、')) })) : null,
    p.cost ? h('p', { class: 'cost' }, nw(p.cost)) : null,
    h('div', { class: 'acts' },
      gmapsButton(p),
      goto ? h('button', { class: 'btn y', type: 'button', 'data-goto': goto.n, 'data-item': goto.uid }, svgIcon(UI.log), ' ', h('span', { class: 'cjk' }, tr('日誌'))) : null));
}

/** The map, for the editor's position picker (null before startMap). */
export const mapNav = () => nav;

/** Create the map (lazily on phones: when the map section comes near the viewport). */
export function startMap() {
  const map = new NavMap({
    container: $('#mapgl'),
    data: D,
    is3D: store.get(K.d3, true, isBool),
    legendEl: $('#legend'),
    hudEls: { sector: $('#hudSector'), coords: $('#hudCoords') },
    popupContent,
    onReady: () => { $('#mapBoot').hidden = true; },
    onError: (msg, soft) => {
      const boot = $('#mapBoot');
      boot.hidden = false;
      boot.classList.add('err');
      fill(boot, h('span', { class: 'hud' }, `NAV SYSTEM // ${soft ? 'WEAK SIGNAL' : 'OFFLINE'}`), h('b', null, msg));
      if (soft) setTimeout(() => { if (map.ready) boot.hidden = true; }, 4000);
    },
    onToggle3D: (on) => store.set(K.d3, on),
    onWarn: (msg) => {
      const el = $('#mapWarn');
      el.hidden = !msg;
      el.textContent = msg || '';
    },
    onMarker: (pinId) => {
      if (!desktop.matches || S.filter === 'all') return;
      hooks.onMarker(pinId);
    },
    onGoto: (n, uid) => hooks.onGoto(n, uid, S.filter !== 'all'),
  });
  nav = map;
  renderLegend();
  map.show(S.filter, filterLabel(S.filter));
  const start = () => map.init().catch(() => {});
  // loading MapLibre failed (offline): try again once the connection is back
  window.addEventListener('online', () => {
    const again = map.retry();
    if (!again) return;
    const boot = $('#mapBoot');
    boot.classList.remove('err');
    fill(boot, h('span', { class: 'hud' }, 'NAV SYSTEM'), h('b', null, tr('地圖載入中…')));
    again.catch(() => {});
  });
  if (desktop.matches || !('IntersectionObserver' in window)) { start(); return; }
  const io = new IntersectionObserver((ents) => {
    if (ents.some((e) => e.isIntersecting)) { io.disconnect(); start(); }
  }, { rootMargin: '600px 0px' });
  io.observe($('#map'));
}

/** trip.json could not be loaded at all: say so where the map would be. */
export function showMapNoData() {
  const boot = $('#mapBoot');
  boot.classList.add('err');
  fill(boot, h('span', { class: 'hud' }, 'NAV SYSTEM // NO DATA'), h('b', null, tr('沒有行程資料，地圖無法顯示。')));
}

/**
 * Show a place on the map. When the map is not beside the button (phones; on desktop, a card in
 * the database) also scroll to the map, with a button back to where the reader was.
 * @param {string} pinId
 * @param {{ day?: number | null, from?: HTMLElement | null }} [opts]  from: the 「地圖」 button
 */
export function locate(pinId, { day = null, from = null } = {}) {
  if (day !== null && S.filter !== day) setFilter(day);
  if (day === null && S.filter !== 'all') setFilter('all');
  const db = !!from?.closest('#db');
  if (from && (db || !desktop.matches)) {
    S.back = { btn: from, db };
    const back = $('#backToLog');
    back.classList.toggle('from-db', db);
    fill(back, '↑ ', h('span', { class: 'cjk' }, db ? tr('回到資料庫') : tr('回到行程')));
    back.hidden = false;
    if (desktop.matches) {
      // the map column is sticky: bring its top under the top bar
      const top = window.scrollY + $('#map').getBoundingClientRect().top - barBottom();
      window.scrollTo({ top, behavior: reduced.matches ? 'instant' : 'smooth' });
    } else {
      scrollToEl($('#map'));
    }
  } else if (from) {
    // desktop, a timeline card: the map is beside it, nothing to go back to (not even an earlier
    // 「回到資料庫」, which would take the reader somewhere else)
    S.back = null;
    $('#backToLog').hidden = true;
  }
  const map = nav;
  // after the map has switched to the filter (its markers are the ones to fly to)
  if (map) S.shown.then(() => map.init()).then(() => map.focus(pinId)).catch(() => {});
}

/**
 * Highlight a marker while the pointer is over its timeline row (desktop, day view).
 * @param {string} pinId
 */
export function hoverPin(pinId) {
  if (!desktop.matches || !nav?.ready || S.filter === 'all') return;
  nav.highlight(pinId);
}

function bind() {
  $('#mapFilters').addEventListener('click', (e) => {
    const b = closest(e, '.mf');
    if (!b) return;
    if (b.dataset.f === 'all') setFilter('all');
    else hooks.onPickDay(Number(b.dataset.f));
  });
  $('#backToLog').addEventListener('click', () => {
    const back = S.back;
    S.back = null;
    $('#backToLog').hidden = true;
    const btn = back?.btn.isConnected ? back.btn : null;
    if (!btn) { scrollToEl($(back?.db ? '#db' : '#log')); return; }
    const li = btn.closest('.tli');
    if (li instanceof HTMLElement && btn.closest('[hidden]')) {
      // another day was picked on the map since (its day is kept, hidden): the log opens the
      // card's day again, at the card
      hooks.onGoto(Number(btn.dataset.day), li.id, true);
    } else if (li instanceof HTMLElement) {
      flashItem(li);
    } else {
      scrollToEl(btn.closest('article') || btn, 'center');
    }
    // keyboard and screen-reader users carry on from the 地圖 button they left with
    btn.focus({ preventScroll: true });
  });
  document.addEventListener('click', (e) => {
    const b = closest(e, '[data-dbloc]');
    if (b) locate(b.dataset.dbloc || '', { from: b });
  });
}
