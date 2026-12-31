// TRIP2077: renders the itinerary from the PocketBase trip record. No framework, no build step.
import { $, $$, $opt, desktop, fill, h } from './dom.js';
import { loadTrip } from './data.js';
import { applyStatic, monthDayLocal, tr } from './i18n.js';
import { pad2 } from './util.js';
import { renderHero } from './hero.js';
import { renderTickets } from './tickets.js';
import { renderStays } from './stays.js';
import { currentDay, flashPin, gotoItem, initLog, refreshLive, setDay, syncTabs } from './log.js';
import { hoverPin, initMapView, locate, setFilter, showMapNoData, startMap } from './mapview.js';
import { renderIntel } from './intel.js';
import { initDB } from './db.js';
import { initTodo } from './todo.js';
import { initChrome, renderFoot } from './foot.js';
import { renderCredits } from './credits.js';
import { initAccount } from './account.js';
import { loadRoutes } from './routes.js';
import { initNet } from './net.js';
import { initPwa } from './pwa.js';
import { refreshSession, session } from './api.js';

/**
 * Logged in and online: renew the token, once the page is drawn and the account controls listen
 * (only a 401 ends the log-in: account.js then loads the page again as a visitor).
 */
function renew() {
  if (session() && navigator.onLine !== false) refreshSession();
}

/** Underline the nav link of the section in view. */
function scrollSpy() {
  const links = $$('[data-nav]');
  /** @param {string | undefined} id */
  const mark = (id) => links.forEach((a) => a.classList.toggle('on', a.dataset.nav === id));
  if (!('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((ents) => {
    ents.filter((e) => e.isIntersecting).forEach((e) => mark(e.target instanceof HTMLElement ? e.target.dataset.section : undefined));
  }, { rootMargin: '-45% 0px -50% 0px' });
  $$('[data-section]').forEach((s) => io.observe(s));
}

/**
 * Short reason for a failed load.
 * @param {unknown} err
 */
function reason(err) {
  if (err instanceof TypeError) return tr('連不到伺服器');
  if (err instanceof SyntaxError) return tr('檔案格式錯誤');
  return err instanceof Error ? err.message : String(err);
}

/**
 * Banner under the top bar (data could not be loaded, or an older copy is shown).
 * @param {'error' | 'warn'} kind
 * @param {string} text
 */
function showAlert(kind, text) {
  const el = $('#dataAlert');
  el.className = `data-alert ${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  const reload = h('button', { class: 'btn', type: 'button' }, tr('重新載入'));
  reload.addEventListener('click', () => location.reload());
  fill(el, h('p', null, text), reload);
  el.hidden = false;
}

/**
 * Run one section; if it throws, the rest of the page still renders.
 * @param {string} sel    where to show the failure
 * @param {string} label
 * @param {() => void} fn
 */
function section(sel, label, fn) {
  try {
    fn();
  } catch (err) {
    console.error(`[trip2077] ${label}`, err);
    const el = $opt(sel);
    if (el) fill(el, h('p', { class: 'empty' }, tr('{label}顯示失敗，請重新整理。', { label })));
  }
}

async function boot() {
  // ?perf: the LCP / CLS / slowest-interaction panel (site/js/perf.js), on screen only
  if (new URLSearchParams(location.search).has('perf')) import('./perf.js').then((m) => m.initPerf()).catch(() => {});
  applyStatic(); // Thai: the page's own aria-labels and placeholder (the text is in both languages)
  initNet();
  initPwa(); // the service worker: registered once the page has loaded (site/js/pwa.js)
  section('#sosPanel', 'SOS', () => initChrome());
  const res = await loadTrip();
  if (!res.model) {
    // Nothing to show: say so everywhere it matters. The emergency numbers are in the HTML.
    console.error('[trip2077] trip data', res.error);
    showAlert('error', tr('行程資料載入失敗（{why}），這台裝置也沒有存過的資料。緊急電話在頁面最下方。', { why: reason(res.error) }));
    $$('.skel').forEach((el) => el.remove()); // the 載入中 placeholders: nothing is coming
    fill($('#dayPanel'), h('p', { class: 'empty' }, tr('沒有行程資料，請確認網路後重新載入。')));
    $('#topStat').textContent = 'NO DATA';
    showMapNoData();
    section('#account', tr('帳號'), () => initAccount(res));
    renew();
    return;
  }
  const D = res.model;
  if (res.from === 'cache') {
    const t = new Date(res.savedAt);
    showAlert('warn', tr('連不到最新的行程資料（{why}），以下是 {when} 存在這台裝置的版本，可能不是最新的。', { why: reason(res.error), when: `${monthDayLocal(t)} ${pad2(t.getHours())}:${pad2(t.getMinutes())}` }));
  }
  section('#tiles', tr('首頁資訊'), () => renderHero(D, { onMinute: () => refreshLive() }));
  section('#tickets', tr('機票'), () => renderTickets(D));
  section('#stays', tr('住宿'), () => renderStays(D));
  section('#dayPanel', tr('任務日誌'), () => initLog(D, {
    onDayShown: (n) => setFilter(n),
    onLocate: (pinId, day, btn) => locate(pinId, { day, from: btn }),
    onHover: (pinId) => hoverPin(pinId),
  }));
  section('#mapFilters', tr('地圖篩選'), () => initMapView(D, {
    // desktop: the log is beside the sticky map, so it goes back to the new day's top; phones keep
    // the map where it is (the log is above it)
    onPickDay: (n) => setDay(n, { rewind: desktop.matches }),
    onGoto: (n, uid, syncMap) => gotoItem(n, uid, syncMap),
    onMarker: (pinId) => flashPin(pinId),
  }, currentDay()));
  section('#intel', tr('交通資訊'), () => renderIntel(D));
  section('#dbGrid', tr('地點資料庫'), () => initDB(D));
  section('#todoList', tr('出發前待辦'), () => initTodo(D));
  section('#sos', tr('緊急電話'), () => renderFoot(D));
  section('#credits', tr('圖片來源'), () => { renderCredits(D); });
  section('#mapBoot', tr('地圖'), () => { startMap(); setFilter(currentDay()); });
  section('#account', tr('帳號'), () => initAccount(res));
  loadRoutes(); // the 參考 lines and the map's routes fill in when this is done
  renew();
  scrollSpy();
  requestAnimationFrame(() => syncTabs());
}

boot();
