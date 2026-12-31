// Footer account controls: LOGIN; once logged in, EDIT MODE and LOGOUT. The editor itself
// (edit/*.js, css/editor.css) is loaded only when it is needed, so a visitor who is not
// logged in gets the page exactly as before, plus the LOGIN button.
import { $, $$, fill, h } from './dom.js';
import { dropFullCopy, logout, session, signedOutHere } from './api.js';
import { K } from './store.js';
import { lanHost } from './util.js';
import { setLang, TH, tr } from './i18n.js';

/** @typedef {import('./types.js').LoadResult} LoadResult */

/** @type {LoadResult | null} */
let res = null;
let editing = false;
/** The editor is opening or closing: a second tap must wait for the first. */
let switching = false;
/** PocketBase refused the log-in (401) in the visit this reload replaced (account.js, K.gone). */
let refused = false;
/** @type {typeof import('./gps.js') | null} */
let gps = null;
/** @type {typeof import('./plan.js') | null} */
let plan = null;

/**
 * The GPS layer and the route planner (with the place search) on the map: on while logged in
 * (and there is a map), off otherwise. On the public URL too since 2026-12-10: its log-in is
 * behind Cloudflare Turnstile, and a VPN back home is not to be needed on the trip.
 * @param {boolean} on
 */
async function gpsOn(on) {
  if (!on) { gps?.stopGps(); plan?.stopPlan(); return; }
  const model = res?.model;
  if (!model) return;
  gps ||= await import('./gps.js');
  if (session()) gps.startGps();
  // the route planner (README 路線) is for editors too
  plan ||= await import('./plan.js');
  if (session()) plan.startPlan(model);
}

/**
 * A log-in or log-out reloads the page: note (a flag only) that the reloaded page should come
 * back to these controls instead of wherever the browser would put it. The browser's own scroll
 * restoration is off for that reload: it would land on a spot measured before the data was drawn.
 */
function markReturn() {
  try { sessionStorage.setItem(K.acct, '1'); } catch { /* blocked storage: the page starts at the top */ }
  history.scrollRestoration = 'manual';
}

/** After that reload, once the page is drawn: back to the account controls, focus on LOGIN / LOGOUT. */
function returnHere() {
  let back = false;
  try {
    back = sessionStorage.getItem(K.acct) !== null;
    sessionStorage.removeItem(K.acct);
  } catch { /* blocked storage */ }
  history.scrollRestoration = 'auto';
  if (!back) return;
  requestAnimationFrame(() => {
    const box = $('#account');
    const btn = [...box.querySelectorAll('.acct-btn')].find((b) => /^LOG(IN|OUT)$/.test(b.textContent?.trim() || ''));
    // The sections above it are drawn only near the screen (content-visibility: auto) and until
    // then stand in at an estimated height: draw them for this once, so the box lands where it
    // really is; after that they keep their real height.
    const below = $$('.below');
    below.forEach((s) => s.classList.add('drawn'));
    box.scrollIntoView({ block: 'center', behavior: 'instant' });
    if (btn instanceof HTMLElement) btn.focus({ preventScroll: true });
    requestAnimationFrame(() => below.forEach((s) => s.classList.remove('drawn')));
  });
}

/**
 * @param {LoadResult} r
 */
export function initAccount(r) {
  res = r;
  try {
    refused = sessionStorage.getItem(K.gone) !== null;
    sessionStorage.removeItem(K.gone);
  } catch { /* blocked storage: no note */ }
  render();
  // PocketBase refused the token (401) later in this visit: the page is the logged-in one, so it
  // loads again as a visitor (like LOGOUT), unless the editor holds unsaved changes: then LOGIN
  // shows here and the editor offers to log in again
  document.addEventListener('trip2077:signedout', () => {
    if (document.documentElement.classList.contains('unsaved')) { render(); return; }
    try { sessionStorage.setItem(K.gone, '1'); } catch { /* blocked storage: no note after the reload */ }
    location.reload();
  });
  returnHere();
  // a save reloads the page: open the editor again where it was
  let resume = false;
  try { resume = sessionStorage.getItem(K.edit) !== null; } catch { /* blocked storage */ }
  if (resume && session()) setEditing(true);
}

/**
 * The log-in window and the editor load only when they are needed; without a connection they
 * cannot, and the tap would look as if nothing happened.
 * @param {boolean} on
 */
function loadError(on) {
  const box = $('#account');
  box.querySelector('.acct-err')?.remove();
  if (on) box.append(h('span', { class: 'acct-note acct-err', role: 'alert' }, tr('沒有載入成功，請確認網路後重新載入網頁。')));
}

function render() {
  const box = $('#account');
  const s = session();
  if (!s) {
    gpsOn(false);
    const b = h('button', { class: 'acct-btn', type: 'button' }, 'LOGIN');
    b.addEventListener('click', async () => {
      loadError(false);
      try {
        const { openLogin } = await import('./edit/login.js');
        // the page was built from the public copy: load it again as the editor
        await openLogin(() => { markReturn(); location.reload(); });
      } catch (err) {
        console.error(err);
        loadError(true);
      }
    });
    // the log-in ended because PocketBase refused the token (not a lost connection)
    fill(box, b, signedOutHere || refused ? h('span', { class: 'acct-note' }, tr('登入已失效，請重新登入')) : null);
    return;
  }
  gpsOn(true);
  const canEdit = res?.from === 'network' && res.raw.public !== true;
  const sw = h('button', { class: 'acct-btn sw', type: 'button', role: 'switch', 'aria-checked': String(editing), disabled: !canEdit }, h('span', { class: 'knob', 'aria-hidden': 'true' }), 'EDIT MODE');
  sw.addEventListener('click', () => {
    // the editor works on the Chinese trip: in Thai the page loads again in Chinese, editor open
    if (TH && !editing) {
      try { sessionStorage.setItem(K.edit, '{}'); } catch { /* blocked storage: the editor stays closed */ }
      setLang('zh');
      return;
    }
    setEditing(!editing);
  });
  const out = h('button', { class: 'acct-btn', type: 'button' }, 'LOGOUT');
  out.addEventListener('click', async () => {
    if (editing) await setEditing(false);
    logout();
    // show the public copy again, and keep no full copy on this device
    dropFullCopy();
    markReturn();
    location.reload();
  });
  // PocketBase's Dashboard; nginx and PocketBase only let it work from the home network
  const admin = lanHost()
    ? [h('a', { class: 'acct-btn acct-admin', href: '/_/', target: '_blank', rel: 'noopener noreferrer' }, 'ADMIN ↗'), h('span', { class: 'acct-note' }, tr('限家中區網'))]
    : null;
  fill(box, h('span', { class: 'hud' }, 'EDITOR //'), sw, out, admin,
    canEdit ? null : h('span', { class: 'acct-note' }, tr('連不到伺服器，暫時不能編輯')));
}

/**
 * Switch edit mode. Closing the editor keeps its draft for this visit.
 * @param {boolean} on
 */
async function setEditing(on) {
  const r = res;
  if (switching || on === editing || !r?.model) return;
  switching = true;
  try {
    const ed = await import('./edit/editor.js');
    if (on) {
      if (r.from !== 'network' || r.raw.public === true) return;
      await ed.openEditor(r, {
        onClose: () => { editing = false; render(); },
        onAuthChange: () => render(),
      });
    } else {
      ed.closeEditor();
    }
    editing = on;
    render();
  } catch (err) {
    console.error(err);
    loadError(true);
  } finally {
    switching = false;
  }
}
