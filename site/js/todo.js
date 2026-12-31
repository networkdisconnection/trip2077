// Pre-departure checklist; ticks are kept in this browser's localStorage.
import { $, $$, extLink, fill, h } from './dom.js';
import { isFlags, K, storageOK, store } from './store.js';
import { cjk, nw } from './ui.js';
import { tr } from './i18n.js';

/** @typedef {import('./types.js').Model} Model */
/** @typedef {import('./types.js').TodoItem} TodoItem */

/** @type {Model} */
let D;

/** @param {Model} model */
export function initTodo(model) {
  D = model;
  render();
  bind();
  if (!storageOK) fill($('#todoStoreNote'), cjk(tr('這個瀏覽器不允許儲存：勾選只在這次瀏覽有效，重新整理就會消失')));
}

/**
 * @param {TodoItem} it
 * @param {boolean} checked
 */
function item(it, checked) {
  return h('label', { class: 'ti' },
    h('input', { type: 'checkbox', 'data-id': it.id, checked }),
    h('span', { class: 'box', 'aria-hidden': 'true' }),
    h('span', { class: 'txt' },
      h('span', { class: 't' }, nw(it.t)),
      it.ref ? h('span', { class: 'ref' }, cjk(tr('手冊 {page}', { page: it.ref }))) : null,
      it.n ? h('span', { class: 'note' }, nw(it.n)) : null,
      // the space keeps the links apart from the text before them, as in the original markup
      it.links ? [' ', h('span', { class: 'lnk' }, it.links.map(([t, u]) => extLink(u, null, `${t} ↗`)))] : null));
}

function render() {
  const st = store.get(K.todo, {}, isFlags);
  const rules = h('div', { class: 'grp' },
    h('h4', null, cjk(tr('禁止攜帶・重要提醒'))),
    h('ul', { class: 'bullets' }, D.baggage.rules.map((r) => h('li', null, nw(r)))),
    h('p', { class: 'hud plain' }, cjk(D.baggage.carry), h('br'), cjk(D.baggage.checked)));
  fill($('#todoList'), D.todo.map((sec) => h('details', { 'data-sec': sec.id, open: sec.open },
    h('summary', null,
      h('span', { class: 'hud' }, sec.en),
      h('h3', null, sec.title),
      h('span', { class: 'cnt', 'data-cnt': sec.id }),
      h('span', { class: 'hud src' }, cjk(tr('來源：{src}', { src: sec.src })))),
    sec.groups.map((g) => h('div', { class: 'grp' },
      g.h ? h('h4', null, cjk(g.h), g.tag ? h('em', null, cjk(g.tag)) : null) : null,
      g.items.map((it) => item(it, Boolean(st[it.id]))))),
    sec.id === 'pack' ? rules : null)));
  counts();
}

function counts() {
  const st = store.get(K.todo, {}, isFlags);
  let done = 0;
  let total = 0;
  D.todo.forEach((sec) => {
    const ids = sec.groups.flatMap((g) => g.items.map((i) => i.id));
    const d = ids.filter((id) => st[id]).length;
    done += d;
    total += ids.length;
    const el = $(`[data-cnt="${sec.id}"]`);
    el.textContent = `${d} / ${ids.length}`;
    el.classList.toggle('done', d === ids.length);
  });
  $('#todoCount').textContent = `${done} / ${total} DONE`;
  $('#todoBar').style.width = `${total ? (done / total) * 100 : 0}%`;
}

function bind() {
  $('#todoList').addEventListener('change', (e) => {
    const cb = e.target;
    if (!(cb instanceof HTMLInputElement) || cb.type !== 'checkbox' || !cb.dataset.id) return;
    const st = { ...store.get(K.todo, {}, isFlags) };
    if (cb.checked) st[cb.dataset.id] = true;
    else delete st[cb.dataset.id];
    store.set(K.todo, st);
    counts();
  });
  /** @type {ReturnType<typeof setTimeout> | 0} */
  let armed = 0;
  const reset = $('#todoReset');
  reset.addEventListener('click', () => {
    const b = reset;
    /** @param {string} t */
    const say = (t) => fill(b, h('span', { class: 'cjk' }, t));
    if (!armed) {
      say(tr('再按一次確認清除'));
      b.classList.add('warn');
      armed = setTimeout(() => { armed = 0; say(tr('清除全部勾選')); b.classList.remove('warn'); }, 4000);
      return;
    }
    clearTimeout(armed);
    armed = 0;
    store.set(K.todo, {});
    $$('#todoList input[type="checkbox"]').forEach((cb) => { if (cb instanceof HTMLInputElement) cb.checked = false; });
    counts();
    say(tr('已清除'));
    b.classList.remove('warn');
    setTimeout(() => say(tr('清除全部勾選')), 1500);
  });
}
