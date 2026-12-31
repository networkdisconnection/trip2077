// Footer: emergency numbers and data sources.
import { $, $opt, fill, h } from './dom.js';
import { cjk, phoneText, telLink } from './ui.js';
import { lanHost } from './util.js';
import { setLang, TH, tr } from './i18n.js';

/** @typedef {import('./types.js').Model} Model */

/** @param {Model} D */
export function renderFoot(D) {
  fill($('#sos'), D.emergency.map((e, i) => telLink(e.n, { class: `frame${i === D.emergency.length - 1 ? ' wide' : ''}` },
    h('b', null, phoneText(e.n)), h('span', null, e.l), e.s ? h('small', null, phoneText(e.s)) : null)));
  $('#sources').textContent = tr('資料來源：{list}。手冊裡的訂位代號、付款資訊不放在這個網站。', { list: D.meta.sources.join(tr('、')) });
}

/**
 * Parts of the page that work without the trip data: the SOS button in the top bar (phones and
 * tablets) and the footer's node line (home network or public URL).
 */
export function initChrome() {
  const node = $opt('#footNode');
  if (node) fill(node, lanHost() ? 'LOCAL NODE' : cjk(tr('PUBLIC RELAY · 機密資料登入後顯示')));
  // the language switch (README 語言): the page loads again in the other language
  const lang = $opt('#langBtn');
  if (lang) {
    lang.setAttribute('aria-label', TH ? 'เปลี่ยนเป็นภาษาจีน (中文)' : '切換成泰文（ภาษาไทย）');
    lang.addEventListener('click', () => setLang(TH ? 'zh' : 'th'));
  }
  const btn = $opt('#sosBtn');
  const panel = $opt('#sosPanel');
  if (!btn || !panel) return;
  /** @param {boolean} open */
  const set = (open) => {
    btn.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
    // a copy of the footer's numbers: from the data, or the ones written into the page
    if (open) fill($('.sos', panel), [...$('#sos').children].map((a) => a.cloneNode(true)));
  };
  btn.addEventListener('click', () => set(panel.hidden !== false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) { set(false); btn.focus(); }
  });
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!panel.hidden && t instanceof Node && !panel.contains(t) && !btn.contains(t)) set(false);
  });
}

