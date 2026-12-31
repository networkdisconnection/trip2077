// Edit mode: a panel beside the page with forms for the trip, a draft of the whole trip data,
// checks and saving. account.js loads it only after log-in, so none of this runs for
// visitors who are not logged in.
//
// Saving: derive() fills in the computed fields, then the same JSON Schema and cross-checks
// as npm run check and PocketBase run here first. PocketBase stores the save only if the trip
// has not changed since it was loaded (otherwise: conflict, nothing is overwritten) and keeps
// the previous version in trip_revisions. After a save the page reloads with the new data and
// the editor opens again where it was. A failed save keeps every unsaved change.
import { fill, h } from '../dom.js';
import { ApiError, saveTrip } from '../api.js';
import { K, store } from '../store.js';
import { derive } from '../derive.js';
import { checkTrip, schemaMessages } from '../check.js';
import { download, ensureCss, fileStamp } from './ui.js';
import { openLogin } from './login.js';
import { PANELS } from './panels.js';

/** @typedef {import('../types.js').Trip} Trip */
/** @typedef {import('../types.js').LoadResult} LoadResult */
/** @typedef {import('../dom.js').Child} Child */
/** @typedef {import('./panels.js').Ctx} Ctx */
/** @typedef {import('./panels.js').TabId} TabId */
/** @typedef {{ instancePath: string, keyword: string, message?: string, params: Record<string, unknown> }} SchemaError */
/** @typedef {((data: unknown) => boolean) & { errors?: SchemaError[] | null }} Validator */
/** @typedef {{ onClose: () => void, onAuthChange: () => void }} EditorHooks */

// Generated from schema/trip.schema.json by tools/build-validator.mjs: no eval, so it runs
// under the site's CSP (no 'unsafe-eval').
const VALIDATOR_URL = new URL('../../vendor/trip-validate/validate.js', import.meta.url).href;
/** @type {Promise<Validator> | null} */
let validatorP = null;
const loadValidator = () => {
  validatorP ||= /** @type {Promise<{ default: Validator }>} */ (import(VALIDATOR_URL)).then((m) => m.default);
  return validatorP;
};

/** @type {[TabId, string][]} */
const TABS = [['meta', '基本'], ['days', '每日'], ['places', '地點'], ['cards', '票卡・住宿'], ['todo', '待辦'], ['history', '版本']];

/**
 * @param {Trip} t
 * @returns {Trip}
 */
const clone = (t) => JSON.parse(JSON.stringify(t));

const S = {
  /** @type {Trip | null} */ saved: null,
  base: '',
  /** @type {Trip | null} */ draft: null,
  /** @type {TabId} */ tab: 'meta',
  /** @type {Record<string, string | number>} */ sub: {},
  /** @type {HTMLElement | null} */ root: null,
  /** @type {HTMLElement | null} */ body: null,
  /** @type {HTMLElement | null} */ msg: null,
  /** @type {HTMLElement | null} */ status: null,
  /** @type {HTMLButtonElement | null} */ saveBtn: null,
  /** @type {HTMLButtonElement | null} */ pill: null,
  dirty: false,
  busy: false,
  /** @type {EditorHooks} */ hooks: { onClose: () => {}, onAuthChange: () => {} },
};

/**
 * @param {Extract<LoadResult, { from: 'network' }>} res
 * @param {EditorHooks} hooks
 */
export async function openEditor(res, hooks) {
  // the public copy has masked fields: saving it would wipe the real ones (PocketBase refuses it too)
  if (res.raw.public === true) throw new Error('the public copy of the trip cannot be edited');
  S.hooks = hooks;
  await ensureCss();
  if (!S.draft || S.base !== res.updated) {
    S.saved = clone(res.raw);
    S.draft = clone(res.raw);
    S.base = res.updated;
  }
  const resume = takeResume();
  if (resume) {
    S.tab = resume.tab;
    S.sub = resume.sub;
  }
  if (!S.root) build();
  collapse(false);
  editing(true);
  renderTab();
  updateStatus();
  if (resume?.msg) say(resume.msg, 'ok');
}

/** Hide the editor; its draft stays for this visit. */
export function closeEditor() {
  if (S.root) S.root.hidden = true;
  if (S.pill) S.pill.hidden = true;
  document.body.classList.remove('editing');
  editing(false);
}

/**
 * Tell the page whether edit mode is on (the mission log stops folding rows by itself).
 * @param {boolean} on
 */
const editing = (on) => document.dispatchEvent(new CustomEvent('trip2077:editing', { detail: on }));

function build() {
  const save = h('button', { class: 'btn y', type: 'button' }, h('span', { class: 'cjk' }, '儲存'));
  save.addEventListener('click', () => { saveDraft('儲存前'); });
  const fold = h('button', { class: 'btn ghost', type: 'button', 'aria-label': '收合編輯面板' }, h('span', { class: 'cjk' }, '收合'));
  fold.addEventListener('click', () => collapse(true));
  const close = h('button', { class: 'btn ghost', type: 'button', 'aria-label': '關閉編輯模式（未儲存的變更會保留到離開這個頁面）' }, h('span', { class: 'cjk' }, '關閉'));
  close.addEventListener('click', () => { closeEditor(); S.hooks.onClose(); });
  const tabs = h('div', { class: 'ed-tabs', role: 'tablist', 'aria-label': '編輯分頁' },
    TABS.map(([id, label]) => h('button', { class: 'ed-tab', type: 'button', role: 'tab', id: `edtab-${id}`, 'data-tab': id, 'aria-controls': 'edBody' }, label)));
  tabs.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-tab]') : null;
    if (!(b instanceof HTMLElement)) return;
    const id = TABS.find(([t]) => t === b.dataset.tab)?.[0];
    if (id) { S.tab = id; renderTab(); }
  });
  tabs.addEventListener('keydown', (e) => {
    const i = TABS.findIndex(([t]) => t === S.tab);
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    S.tab = TABS[(i + d + TABS.length) % TABS.length][0];
    renderTab();
    document.getElementById(`edtab-${S.tab}`)?.focus();
  });
  S.status = h('p', { class: 'ed-status', role: 'status' });
  S.msg = h('div', { class: 'ed-msg', hidden: true });
  S.body = h('div', { class: 'ed-body', id: 'edBody', role: 'tabpanel' });
  S.saveBtn = save;
  S.root = h('aside', { class: 'ed', id: 'editor', 'aria-label': '編輯模式' },
    h('div', { class: 'ed-head' },
      h('p', { class: 'hud' }, 'EDIT MODE // ', h('span', { class: 'cjk' }, '編輯')),
      S.status,
      h('div', { class: 'ed-acts' }, save, fold, close)),
    S.msg,
    tabs,
    S.body);
  S.pill = h('button', { class: 'ed-pill', type: 'button', hidden: true }, 'EDIT ▸');
  S.pill.addEventListener('click', () => collapse(false));
  document.body.append(S.root, S.pill);
  window.addEventListener('beforeunload', (e) => {
    if (!S.dirty) return;
    e.preventDefault();
    e.returnValue = '';
  });
}

/** @param {boolean} on  fold the panel away (map picking, or to look at the page) */
function collapse(on) {
  if (!S.root || !S.pill) return;
  S.root.hidden = on;
  S.pill.hidden = !on;
  document.body.classList.toggle('editing', !on);
}

/** @returns {Ctx} */
function ctx() {
  if (!S.draft || !S.saved) throw new Error('editor not open');
  return {
    draft: S.draft,
    saved: S.saved,
    sub: S.sub,
    changed: scheduleStatus,
    rerender: () => renderTab(true),
    say,
    save: saveDraft,
    replaceDraft: (d) => { S.draft = d; renderTab(); updateStatus(); },
    collapse,
    validate,
    download,
  };
}

/** @param {boolean} [keepScroll] */
function renderTab(keepScroll = false) {
  const body = S.body;
  if (!body || !S.root) return;
  const top = keepScroll ? body.scrollTop : 0;
  for (const b of S.root.querySelectorAll('.ed-tab')) {
    if (!(b instanceof HTMLElement)) continue;
    const on = b.dataset.tab === S.tab;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  body.setAttribute('aria-labelledby', `edtab-${S.tab}`);
  fill(body, PANELS[S.tab](ctx()));
  body.scrollTop = top;
}

let statusTimer = 0;
function scheduleStatus() {
  clearTimeout(statusTimer);
  statusTimer = window.setTimeout(updateStatus, 150);
}

function updateStatus() {
  S.dirty = Boolean(S.draft && S.saved && JSON.stringify(S.draft) !== JSON.stringify(S.saved));
  // a new version of the site does not reload this page under unsaved changes (site/js/pwa.js)
  document.documentElement.classList.toggle('unsaved', S.dirty);
  if (S.status) S.status.textContent = S.busy ? '處理中…' : S.dirty ? '有未儲存的變更' : '沒有未儲存的變更';
  if (S.saveBtn) S.saveBtn.disabled = S.busy || !S.dirty;
  if (S.pill) fill(S.pill, 'EDIT ▸', S.dirty ? h('span', { class: 'cjk' }, ' 未儲存') : null);
}

/**
 * Message under the header.
 * @param {string} text
 * @param {'ok' | 'err' | 'info'} [kind]
 * @param {...Child} extra
 */
function say(text, kind = 'info', ...extra) {
  const m = S.msg;
  if (!m) return;
  m.className = `ed-msg ${kind}`;
  m.setAttribute('role', kind === 'err' ? 'alert' : 'status');
  fill(m, h('p', null, text), ...extra);
  m.hidden = false;
}

/**
 * @param {string} title
 * @param {string[]} list
 */
function sayList(title, list) {
  const shown = list.slice(0, 12);
  say(title, 'err', h('ul', null, shown.map((x) => h('li', null, x))), list.length > shown.length ? h('p', null, `……還有 ${list.length - shown.length} 項`) : null);
}

/**
 * The checks a save must pass (the server runs them again).
 * @param {Trip} next
 * @returns {Promise<{ errors: string[], warnings: string[] }>}
 */
async function validate(next) {
  const v = await loadValidator();
  if (!v(next)) return { errors: schemaMessages(v.errors || []), warnings: [] };
  const r = checkTrip(next);
  if (S.saved && JSON.stringify(next.emergency) !== JSON.stringify(S.saved.emergency)) {
    r.errors.push('緊急電話也寫在 index.html 裡（資料載入失敗時用），不能只在這裡改；要改請改程式碼。');
  }
  return r;
}

/**
 * @param {string} note   label for the version this save replaces (shown in 版本)
 * @param {Trip} [data]   what to save (default: the draft)
 */
async function saveDraft(note, data) {
  const src = data || S.draft;
  if (S.busy || !src) return;
  S.busy = true;
  updateStatus();
  say('檢查中…');
  try {
    const next = derive(src);
    const { errors } = await validate(next);
    if (errors.length) { sayList('還不能儲存，請先修正：', errors); return; }
    say('儲存中…');
    const { updated } = await saveTrip(next, S.base, note);
    // the page reloads with the new data; until then this device's copy is the new version too
    store.set(K.trip, { savedAt: Date.now(), trip: next, updated });
    S.saved = clone(next);
    S.draft = clone(next);
    S.base = updated;
    S.dirty = false;
    putResume('已儲存。上一版留在「版本」裡，需要時可以還原。');
    location.reload();
  } catch (err) {
    saveFailed(err);
  } finally {
    S.busy = false;
    updateStatus();
  }
}

/** @param {unknown} err */
function saveFailed(err) {
  const exportBtn = () => {
    const b = h('button', { class: 'btn', type: 'button' }, h('span', { class: 'cjk' }, '匯出我的草稿'));
    b.addEventListener('click', () => { if (S.draft) download(`trip-draft-${fileStamp()}.json`, `${JSON.stringify(S.draft, null, 2)}\n`); });
    return b;
  };
  if (!(err instanceof ApiError)) {
    console.error('[editor] save', err);
    say(`儲存失敗：${err instanceof Error ? err.message : String(err)}。表單內容都還在。`, 'err');
    return;
  }
  if (err.kind === 'conflict') {
    const reload = h('button', { class: 'btn', type: 'button' }, h('span', { class: 'cjk' }, '重新載入（放棄這些變更）'));
    reload.addEventListener('click', () => { S.dirty = false; location.reload(); });
    say('這份行程在別的地方被更新過（例如另一台裝置），為了不覆蓋，這次沒有存。可以先匯出草稿，重新載入後再改。', 'err', h('div', { class: 'ed-acts' }, exportBtn(), reload));
    return;
  }
  if (err.kind === 'auth') {
    const again = h('button', { class: 'btn y', type: 'button' }, h('span', { class: 'cjk' }, '重新登入'));
    again.addEventListener('click', () => openLogin(() => { S.hooks.onAuthChange(); say('已重新登入，可以再按一次「儲存」。', 'ok'); }));
    say('登入已過期（或沒有權限），這次沒有存。表單內容都還在，重新登入後再按「儲存」。', 'err', h('div', { class: 'ed-acts' }, again));
    return;
  }
  if (err.kind === 'forbidden') { say(`伺服器拒絕了這次儲存（沒有權限）：${err.message}。表單內容都還在。`, 'err'); return; }
  if (err.kind === 'challenge') { say('Cloudflare 要先通過驗證，這次沒有存。表單內容都還在：先匯出草稿，再點畫面上方的「前往驗證」，回來後再存。', 'err', h('div', { class: 'ed-acts' }, exportBtn())); return; }
  // the server's checks: a heading line, then one line per problem (pb_hooks/lib/trip.js);
  // PocketBase ends its messages with a period of its own
  if (err.kind === 'invalid') {
    const lines = err.message.replace(/\.$/, '').split('\n').map((s) => s.trim()).filter(Boolean);
    sayList(lines.length > 1 ? `伺服器拒絕了這次儲存，${lines[0]}` : '伺服器拒絕了這次儲存：', lines.length > 1 ? lines.slice(1) : lines);
    return;
  }
  if (err.kind === 'rate') { say('操作太頻繁，請稍後再按「儲存」。表單內容都還在。', 'err'); return; }
  if (err.kind === 'network') { say(`${err.message}，這次沒有存。表單內容都還在，可以稍後再按「儲存」。`, 'err', h('div', { class: 'ed-acts' }, exportBtn())); return; }
  say(`儲存失敗（${err.status || ''} ${err.message}）。表單內容都還在。`, 'err', h('div', { class: 'ed-acts' }, exportBtn()));
}

/** @param {string} msg */
function putResume(msg) {
  try { sessionStorage.setItem(K.edit, JSON.stringify({ tab: S.tab, sub: S.sub, msg })); } catch { /* blocked storage: the editor just stays closed */ }
}

/** @returns {{ tab: TabId, sub: Record<string, string | number>, msg: string } | null} */
function takeResume() {
  try {
    const raw = sessionStorage.getItem(K.edit);
    sessionStorage.removeItem(K.edit);
    if (!raw) return null;
    const v = JSON.parse(raw);
    const tab = TABS.find(([t]) => t === v?.tab)?.[0];
    if (!tab) return null;
    /** @type {Record<string, string | number>} */
    const sub = {};
    if (v.sub && typeof v.sub === 'object') {
      for (const [k, x] of Object.entries(v.sub)) if (typeof x === 'string' || typeof x === 'number') sub[k] = x;
    }
    return { tab, sub, msg: typeof v.msg === 'string' ? v.msg : '' };
  } catch {
    return null;
  }
}
