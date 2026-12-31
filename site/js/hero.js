// Home: kicker, info tiles and the countdown tile.
import { $, $opt, fill, h } from './dom.js';
import { fmt, monthDay, pad2 } from './util.js';
import { cjk, classified, masked } from './ui.js';
import { tripDayNow } from './data.js';
import { tr } from './i18n.js';

/** @typedef {import('./types.js').Model} Model */
/** @typedef {import('./dom.js').Child} Child */

/**
 * @param {string} label
 * @param {Child} big
 * @param {Child} small
 */
const tile = (label, big, small) => h('div', { class: 'tile frame' }, h('span', { class: 'hud' }, label), h('b', null, big), h('small', null, small));

/**
 * @param {Model} D
 * @param {{ onMinute?: () => void }} [hooks]  called whenever the countdown's minute changes
 */
export function renderHero(D, hooks = {}) {
  const m = D.meta;
  fill($('#heroKicker'), cjk(m.kicker));
  const title = $('h1.glitch');
  title.dataset.text = m.title;
  $('span', title).textContent = m.title;
  // can break only at the "//", never inside "11 NIGHTS"
  $('#logAside').textContent = `${m.days}\u00a0DAYS // ${m.nights}\u00a0NIGHTS`;
  // "曼谷 7 晚＋芭達雅 4 晚": each stay stays on one line, ＋ goes with the stay after it
  const nights = D.stays.map((id, i) => h('span', { class: 'nw' }, `${i ? tr('＋') : ''}${tr('{city} {n} 晚', { city: D.cities[D.stayInfo[id].city].zh, n: D.stayInfo[id].nights })}`));
  fill($('#heroSub'), h('span', null, m.sub), h('span', { class: 'hud' }, m.route));
  const waypoints = Object.keys(D.places).length;
  fill($('#tiles'),
    tile('DATE', [monthDay(m.start), h('i', { class: 'to' }, '—'), monthDay(m.end)], m.occasion),
    tile('DURATION', [m.days, h('i', null, 'D'), m.nights, h('i', null, 'N')], [tr('{d} 天 {n} 夜・', { d: m.days, n: m.nights }), nights]),
    tile('WAYPOINTS', waypoints, tr('個地點・{n} 個地圖標點', { n: D.allPins.length })),
    tile('BUDGET // TWD', fmt(m.budget.totalTwd), tr('預算 {budget}・剩 {left}', { budget: fmt(m.budget.twd), left: fmt(m.budget.leftTwd) })),
    h('div', { class: 'tile tile-count frame', id: 'countTile', 'aria-live': 'off' }));
  const tick = countdown(D, hooks.onMinute);
  tick();
  setInterval(tick, 1000);
  window.addEventListener('resize', fitTopStat);
  document.fonts?.addEventListener('loadingdone', fitTopStat);
}

/**
 * The top bar's status: `main` always; ` // more` only while it fits, so nothing shows cut off
 * with "…" (on a phone the countdown stays, the route goes).
 * @param {string} main
 * @param {string} [more]
 */
function topStat(main, more = '') {
  fill($('#topStat'), h('span', null, main), more ? h('span', { class: 'ts-more' }, `\u00a0// ${more}`) : null);
  fitTopStat();
}

function fitTopStat() {
  const el = $opt('#topStat');
  if (!el) return;
  el.classList.remove('short');
  if (el.scrollWidth > el.clientWidth + 1) el.classList.add('short');
}

/**
 * @param {Child} n
 * @param {string} unit
 */
const unit = (n, unit) => h('div', null, h('b', null, n), h('span', null, unit));
const sep = () => h('span', { class: 'sep', 'aria-hidden': 'true' }, ':');

/**
 * Returns the per-second updater for the countdown tile and the top status line.
 * @param {Model} D
 * @param {(() => void) | undefined} onMinute
 */
function countdown(D, onMinute) {
  let lastCount = '';
  const [out, ret] = D.flights;
  /**
   * "AB123 · 2030.01.15 09:00 TPE T1"
   * @param {import('./types.js').Flight} f
   */
  const departure = (f) => `${f.code} · ${f.date} ${f.from.time} ${f.from.code}${f.from.term ? ` ${f.from.term}` : ''}`;
  if (D.public) return publicCountdown(D, onMinute);
  return () => {
    const m = D.meta;
    const now = Date.now();
    const dep = Date.parse(m.depart);
    const retDep = Date.parse(m.returnDepart);
    const end = Date.parse(m.returnArrive);
    let label;
    let target;
    let foot;
    if (now < dep) { label = 'DEPARTURE IN'; target = dep; foot = departure(out); }
    else if (now < retDep) { label = `MISSION ACTIVE // DAY ${pad2(tripDayNow(D, now) || D.days.length)} / ${D.days.length} · RETURN IN`; target = retDep; foot = departure(ret); }
    else if (now < end) { label = `IN FLIGHT // ${ret.code}`; target = end; foot = tr('{time} 抵達{city}', { time: ret.to.time, city: ret.to.city }) + (ret.to.term ? ` ${ret.to.term}` : ''); }
    else { label = 'MISSION COMPLETE'; target = now; foot = 'WELCOME HOME'; }
    const ms = Math.max(0, target - now);
    const d = Math.floor(ms / 86400000);
    const hr = Math.floor(ms / 3600000) % 24;
    const mi = Math.floor(ms / 60000) % 60;
    const key = `${label}|${d}|${hr}|${mi}`;
    if (key === lastCount) return;
    lastCount = key;
    fill($('#countTile'),
      h('span', { class: 'hud' }, label),
      h('div', { class: 'count', role: 'timer', 'aria-label': tr('{d} 天 {h} 小時 {m} 分', { d, h: hr, m: mi }) },
        unit(pad2(d), tr('天')), sep(), unit(pad2(hr), tr('時')), sep(), unit(pad2(mi), tr('分'))),
      h('small', null, foot));
    const live = tripDayNow(D, now);
    if (now < dep) topStat(`T-${d}D ${pad2(hr)}H`, m.route);
    else topStat(live ? `LIVE // DAY ${pad2(live)}` : label);
    onMinute?.();
  };
}

/** @type {Intl.DateTimeFormat | null} made on first use, kept: the countdown asks every second */
let tpeFmt = null;
/** Today's date in Taipei, as a day number (days since 1970-01-01). */
const tpeDay = (/** @type {number} */ t) => {
  tpeFmt ||= new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' });
  return isoDay(tpeFmt.format(t));
};
/** "2030-01-15" → day number. */
const isoDay = (/** @type {string} */ iso) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86400000;

/**
 * The countdown on the public copy, which has no flight times: calendar days (Taipei) to the
 * first and the last day of the trip, i.e. 1/15 minus today's date; hours, minutes and the flight
 * are masked. No LIVE. An editor's countdown runs to the departure itself, so from that time of
 * day to midnight it shows one day less than this one.
 * @param {Model} D
 * @param {(() => void) | undefined} onMinute
 */
function publicCountdown(D, onMinute) {
  let lastCount = '';
  const m = D.meta;
  const start = Date.parse(`${m.start}T00:00:00+08:00`);
  const end = Date.parse(`${m.end}T00:00:00+08:00`);
  const hidden = () => masked('██');
  return () => {
    const now = Date.now();
    let label;
    let target;
    if (now < start) { label = 'DEPARTURE IN'; target = start; }
    else if (now < end) { label = `MISSION ACTIVE // DAY ${pad2(tripDayNow(D, now) || D.days.length)} / ${D.days.length} · RETURN IN`; target = end; }
    else { label = 'MISSION COMPLETE'; target = now; }
    const d = target === now ? 0 : Math.max(0, isoDay(target === start ? m.start : m.end) - tpeDay(now));
    const key = `${label}|${d}`;
    if (key === lastCount) return;
    lastCount = key;
    fill($('#countTile'),
      h('span', { class: 'hud' }, label),
      h('div', { class: 'count', role: 'timer', 'aria-label': tr('{d} 天', { d }) },
        unit(pad2(d), tr('天')), sep(), unit(hidden(), tr('時')), sep(), unit(hidden(), tr('分'))),
      h('small', null, now < end ? classified() : 'WELCOME HOME'));
    if (now < start) topStat(`T-${d}D`, m.route);
    else topStat(m.route);
    onMinute?.();
  };
}
