// Editor log-in dialog (email + password). The password is never stored; only PocketBase's
// token is kept (localStorage, until it expires after 7 days). Only accounts of the editors
// collection can log in here; a superuser account (Dashboard) cannot.
// The form is method="post" with unnamed inputs and the CSP has form-action 'none': even if
// it were ever submitted natively, nothing would reach the address bar or a log.
// Away from the home network (the public URL) the dialog also shows Cloudflare's Turnstile,
// whose script loads only when the dialog opens there: a visitor who never logs in never
// fetches it. Each attempt sends the widget's token, which is good once, and the widget then
// gets a new one for the next try. PocketBase checks it (pb_hooks/lib/turnstile.js; README
// 安全設定「Turnstile」).
import { h } from '../dom.js';
import { ApiError, login, logout } from '../api.js';
import { ensureCss } from './ui.js';
import { TH, tr } from '../i18n.js';
import { lanHost } from '../util.js';
import { SITEKEY } from '../config.js';

/** The action PocketBase expects (pb_hooks/lib/turnstile.js ACTION). */
const ACTION = 'login';
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/**
 * The part of Cloudflare's Turnstile API (its api.js) the dialog uses.
 * @typedef {object} Turnstile
 * @property {(el: HTMLElement, options: Record<string, unknown>) => string | null | undefined} render
 * @property {(id: string) => void} reset
 * @property {(id: string) => void} remove
 */

/** @returns {Turnstile | undefined} */
const turnstileApi = () => /** @type {{ turnstile?: Turnstile }} */ (/** @type {unknown} */ (window)).turnstile;

/** @type {Promise<Turnstile> | null} */
let loading = null;

/** Cloudflare's script, once per page, the first time a dialog needs it. */
function loadTurnstile() {
  const ready = turnstileApi();
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise((resolve, reject) => {
    const s = h('script', { src: SCRIPT });
    const fail = () => { loading = null; s.remove(); reject(new Error('Turnstile')); };
    s.addEventListener('load', () => { const t = turnstileApi(); if (t) resolve(t); else fail(); });
    s.addEventListener('error', fail);
    document.head.append(s);
  });
  return loading;
}

/**
 * @param {unknown} err
 */
function message(err) {
  if (err instanceof ApiError) {
    if (err.kind === 'rate') return tr('嘗試太多次了，請過 1 分鐘再試。');
    if (err.kind === 'network') return tr('{why}，請確認網路後再試。', { why: err.message });
    if (err.kind === 'forbidden') return tr('沒有通過 Cloudflare 的人機驗證，請再試一次。');
    if (err.status === 400) return tr('email 或密碼不對。請用後台 editors 裡的帳號（superuser 帳號不能在這裡登入）。');
    return tr('登入失敗（{why}）。', { why: err.status || err.message });
  }
  return tr('登入失敗，請再試一次。');
}

/**
 * @param {() => void} onDone  called after a successful log-in
 */
export async function openLogin(onDone) {
  await ensureCss();
  if (document.getElementById('lgTitle')) return; // a second tap while the first one was still loading
  // away from the home network, PocketBase wants a Turnstile token with the log-in
  const box = lanHost() ? null : h('div', { class: 'ed-ts' });
  const email = h('input', { type: 'email', id: 'lgEmail', autocomplete: 'username', required: true, spellcheck: 'false', autocapitalize: 'off' });
  const pw = h('input', { type: 'password', id: 'lgPw', autocomplete: 'current-password', required: true });
  const err = h('p', { class: 'ed-err', id: 'lgErr', role: 'alert', hidden: true });
  const submit = h('button', { class: 'btn y', type: 'submit' }, h('span', { class: 'cjk' }, tr('登入')));
  const cancel = h('button', { class: 'btn ghost', type: 'button' }, h('span', { class: 'cjk' }, tr('取消')));
  const form = h('form', { class: 'ed-form', method: 'post', novalidate: true },
    h('h2', { class: 'ed-dlg-title', id: 'lgTitle' }, 'EDITOR LOGIN ', h('span', { class: 'cjk' }, tr('// 編輯登入'))),
    h('p', { class: 'ed-hint' }, tr('用後台（/_/）editors 裡建立的帳號登入；superuser 帳號只能用在後台。')),
    h('div', { class: 'ed-row' }, h('label', { for: 'lgEmail' }, 'Email'), email),
    h('div', { class: 'ed-row' }, h('label', { for: 'lgPw' }, tr('密碼')), pw),
    box,
    err,
    h('div', { class: 'ed-acts' }, submit, cancel));
  const dlg = h('dialog', { class: 'ed-dialog', 'aria-labelledby': 'lgTitle' }, form);
  document.body.append(dlg);

  /** @type {Turnstile | null} */
  let ts = null;
  let widget = '';
  let token = '';
  let tsError = false; // the message shown is the widget's own: a new token clears it
  /** @param {string} text @param {boolean} [fromWidget] */
  const showErr = (text, fromWidget = false) => {
    err.textContent = text;
    err.hidden = false;
    tsError = fromWidget;
  };
  const close = () => {
    pw.value = '';
    if (ts && widget) ts.remove(widget);
    dlg.close();
    dlg.remove();
  };
  cancel.addEventListener('click', close);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });

  if (box) {
    loadTurnstile().then((t) => {
      if (!dlg.isConnected) return; // closed meanwhile
      ts = t;
      widget = t.render(box, {
        sitekey: SITEKEY,
        action: ACTION,
        theme: 'dark',
        size: 'flexible',
        language: TH ? 'th' : 'zh-tw',
        'response-field': false,
        callback: (/** @type {string} */ value) => {
          token = value;
          if (tsError) { err.hidden = true; tsError = false; }
        },
        'expired-callback': () => { token = ''; },
        'error-callback': (/** @type {string} */ code) => {
          token = '';
          showErr(tr('人機驗證出錯（{code}），請再試一次。', { code }), true);
          return true;
        },
      }) || '';
    }).catch(() => showErr(tr('Cloudflare 的人機驗證載入不了：請確認網路，再重新打開登入視窗。'), true));
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    if (!email.value.trim() || !pw.value) {
      showErr(tr('請輸入 email 和密碼。'));
      return;
    }
    if (box && !token) {
      showErr(tr('請等下面的 Cloudflare 人機驗證完成，再按登入。'));
      return;
    }
    submit.disabled = true;
    const sent = token;
    token = ''; // good once: the next attempt needs the widget's next token
    try {
      const s = await login(email.value.trim(), pw.value, sent);
      if (s.exp <= Date.now()) {
        // the token's expiry is already past by this device's clock
        logout();
        pw.value = '';
        showErr(tr('帳號密碼正確，但這台裝置的時間和伺服器差太多，登入一開始就算過期了。請校正裝置的日期時間後再登入。'));
        return;
      }
      close();
      onDone();
    } catch (er) {
      pw.value = '';
      showErr(message(er));
      pw.focus();
    } finally {
      submit.disabled = false;
      if (ts && widget && dlg.isConnected) ts.reset(widget);
    }
  });
  dlg.showModal();
  email.focus();
}
