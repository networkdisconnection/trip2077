// Form controls bound to the draft: every control writes into the object it edits on input,
// then calls `changed`. Optional fields are removed from the object when emptied, so the data
// keeps the same shape as before (no empty strings where a field was absent).
import { h } from '../dom.js';
import { confirmButton, miniButton, moveItem } from './ui.js';

/** @typedef {Record<string, unknown>} Obj */
/** @typedef {() => void} Changed */
/** @typedef {[string, string][]} Options  value, label */

let seq = 0;
/** @param {string} p */
const nextId = (p) => `${p}${(seq += 1)}`;

/**
 * Label + control (+ hint) in one row.
 * @param {string} label
 * @param {HTMLElement} control
 * @param {string} [hint]
 * @param {string} [cls]
 */
export function row(label, control, hint, cls = '') {
  if (!control.id) control.id = nextId('f');
  const hintEl = hint ? h('p', { class: 'ed-hint', id: `${control.id}-h` }, hint) : null;
  if (hintEl) control.setAttribute('aria-describedby', hintEl.id);
  return h('div', { class: `ed-row${cls ? ` ${cls}` : ''}` }, h('label', { for: control.id }, label), control, hintEl);
}

/**
 * @typedef {object} TextOpts
 * @property {string} label
 * @property {boolean} [optional]   empty → the key is removed
 * @property {boolean} [area]       multi-line
 * @property {string} [hint]
 * @property {string} [pattern]
 * @property {string} [placeholder]
 * @property {(v: string) => string} [fromInput]  normalise what was typed (e.g. upper case)
 */

/**
 * @param {Obj} obj
 * @param {string} key
 * @param {TextOpts} o
 * @param {Changed} changed
 */
export function text(obj, key, o, changed) {
  const el = o.area
    ? h('textarea', { rows: 3, placeholder: o.placeholder || null })
    : h('input', { type: 'text', pattern: o.pattern || null, placeholder: o.placeholder || null, autocomplete: 'off' });
  const v = obj[key];
  el.value = typeof v === 'string' ? v : '';
  el.addEventListener('input', () => {
    const val = o.fromInput ? o.fromInput(el.value) : el.value;
    if (!val && o.optional) delete obj[key];
    else obj[key] = val;
    changed();
  });
  return row(o.label, el, o.hint);
}

/**
 * @param {Obj} obj
 * @param {string} key
 * @param {{ label: string, int?: boolean, optional?: boolean, hint?: string, min?: number }} o
 * @param {Changed} changed
 */
export function num(obj, key, o, changed) {
  const el = h('input', { type: 'number', step: o.int ? '1' : 'any', inputmode: o.int ? 'numeric' : 'decimal', min: o.min ?? null });
  const v = obj[key];
  el.value = typeof v === 'number' ? String(v) : '';
  el.addEventListener('input', () => {
    if (el.value === '') {
      if (o.optional) delete obj[key];
      changed();
      return;
    }
    const n = Number(el.value);
    if (Number.isFinite(n) && (!o.int || Number.isInteger(n))) { obj[key] = n; changed(); }
  });
  return row(o.label, el, o.hint);
}

/**
 * HH:MM (24 h).
 * @param {Obj} obj
 * @param {string} key
 * @param {{ label: string, optional?: boolean, hint?: string }} o
 * @param {Changed} changed
 */
export function time(obj, key, o, changed) {
  const el = h('input', { type: 'time', step: 60 });
  const v = obj[key];
  el.value = typeof v === 'string' ? v : '';
  el.addEventListener('input', () => {
    if (!el.value && o.optional) delete obj[key];
    else obj[key] = el.value;
    changed();
  });
  return row(o.label, el, o.hint);
}

/** @type {Options} */
const DAY_SHIFT = [['', '當天'], ['1', '+1 隔天'], ['-1', '−1 前一天']];

/**
 * An HH:MM that may end in +1 / −1 (a day header's out / back time): time + day shift.
 * @param {Obj} obj
 * @param {string} key
 * @param {string} label
 * @param {Changed} changed
 */
export function timeDay(obj, key, label, changed) {
  const v = typeof obj[key] === 'string' ? String(obj[key]) : '';
  const m = /^(\d\d:\d\d)([+-]1)?$/.exec(v);
  const t = h('input', { type: 'time', step: 60, 'aria-label': `${label}時間` });
  t.value = m ? m[1] : '';
  const d = h('select', { 'aria-label': `${label}是哪一天` }, DAY_SHIFT.map(([val, l]) => h('option', { value: val }, l)));
  d.value = m?.[2] ? String(Number(m[2])) : '';
  const write = () => {
    obj[key] = t.value ? `${t.value}${d.value === '1' ? '+1' : d.value === '-1' ? '-1' : ''}` : '';
    changed();
  };
  t.addEventListener('input', write);
  d.addEventListener('change', write);
  t.id = nextId('f');
  return h('div', { class: 'ed-row' }, h('label', { for: t.id }, label), h('div', { class: 'ed-pair' }, t, d));
}

/**
 * A timeline item's day shift (dd: +1 / −1, absent = same day).
 * @param {Obj} obj
 * @param {Changed} changed
 */
export function dayShift(obj, changed) {
  const el = h('select', null, DAY_SHIFT.map(([val, l]) => h('option', { value: val }, l)));
  el.value = obj.dd === 1 || obj.dd === -1 ? String(obj.dd) : '';
  el.addEventListener('change', () => {
    if (el.value === '') delete obj.dd;
    else obj.dd = Number(el.value);
    changed();
  });
  return row('時間是哪一天', el);
}

/**
 * @param {Obj} obj
 * @param {string} key
 * @param {{ label: string, options: Options, optional?: string, hint?: string }} o
 *   optional: label of the "none" choice; choosing it removes the key
 * @param {Changed} changed
 * @param {(value: string) => void} [after]
 */
export function select(obj, key, o, changed, after) {
  /** @type {Options} */
  const opts = o.optional !== undefined ? [['', o.optional], ...o.options] : o.options;
  const el = h('select', null, opts.map(([val, l]) => h('option', { value: val }, l)));
  const v = obj[key];
  el.value = typeof v === 'string' ? v : '';
  el.addEventListener('change', () => {
    if (!el.value && o.optional !== undefined) delete obj[key];
    else obj[key] = el.value;
    changed();
    after?.(el.value);
  });
  return row(o.label, el, o.hint);
}

/**
 * A flag that is either true or absent (offmap, approx).
 * @param {Obj} obj
 * @param {string} key
 * @param {{ label: string, hint?: string }} o
 * @param {Changed} changed
 * @param {(on: boolean) => void} [after]
 */
export function flag(obj, key, o, changed, after) {
  const el = h('input', { type: 'checkbox', checked: obj[key] === true });
  el.addEventListener('change', () => {
    if (el.checked) obj[key] = true;
    else delete obj[key];
    changed();
    after?.(el.checked);
  });
  return checkRow(el, o.label, o.hint);
}

/**
 * A checkbox inside its label, so the whole row (at least 44 px high) is the tap target.
 * @param {HTMLInputElement} box
 * @param {string} label
 * @param {string} [hint]
 */
export function checkRow(box, label, hint) {
  return h('div', { class: 'ed-row' }, h('label', { class: 'ed-check' }, box, h('span', null, label)), hint ? h('p', { class: 'ed-hint' }, hint) : null);
}

/**
 * A list of strings, one per line.
 * @param {Obj} obj
 * @param {string} key
 * @param {{ label: string, optional?: boolean, hint?: string }} o
 * @param {Changed} changed
 */
export function lines(obj, key, o, changed) {
  const el = h('textarea', { rows: 4 });
  const v = obj[key];
  el.value = Array.isArray(v) ? v.map(String).join('\n') : '';
  el.addEventListener('input', () => {
    const list = el.value.split('\n').map((x) => x.trim()).filter(Boolean);
    if (!list.length && o.optional) delete obj[key];
    else obj[key] = list;
    changed();
  });
  return row(o.label, el, o.hint || '一行一項');
}

/**
 * @typedef {object} Col
 * @property {string} label
 * @property {'text' | 'int' | 'url'} type
 */

/**
 * Rows of fixed-length tuples ([label, value], [類別, 項目, 金額]) with add / up / down / remove.
 * @param {unknown[][]} list   edited in place
 * @param {{ label: string, cols: Col[], blank: () => unknown[], addLabel: string }} o
 * @param {Changed} changed
 */
export function tuples(list, o, changed) {
  const box = h('div', { class: 'ed-tuples', role: 'group', 'aria-label': o.label });
  const draw = () => {
    box.replaceChildren(
      h('p', { class: 'ed-sub' }, o.label),
      ...list.map((t, i) => h('div', { class: 'ed-tuple' },
        ...o.cols.map((c, k) => {
          const el = h('input', {
            type: c.type === 'int' ? 'number' : c.type === 'url' ? 'url' : 'text',
            inputmode: c.type === 'int' ? 'numeric' : null,
            step: c.type === 'int' ? '1' : null,
            'aria-label': `第 ${i + 1} 列 ${c.label}`,
            placeholder: c.label,
            autocomplete: 'off',
          });
          const v = t[k];
          el.value = v === undefined || v === null ? '' : String(v);
          el.addEventListener('input', () => {
            if (c.type === 'int') {
              const n = Number(el.value);
              if (el.value !== '' && Number.isInteger(n)) t[k] = n;
            } else t[k] = el.value;
            changed();
          });
          return el;
        }),
        miniButton('↑', `第 ${i + 1} 列上移`, () => { if (moveItem(list, i, -1)) { changed(); draw(); } }, i === 0),
        miniButton('↓', `第 ${i + 1} 列下移`, () => { if (moveItem(list, i, 1)) { changed(); draw(); } }, i === list.length - 1),
        confirmButton('✕', () => { list.splice(i, 1); changed(); draw(); }, { aria: `刪除第 ${i + 1} 列`, confirm: '確定刪除' }))),
      (() => {
        const add = h('button', { class: 'btn ghost', type: 'button' }, `＋ ${o.addLabel}`);
        add.addEventListener('click', () => { list.push(o.blank()); changed(); draw(); });
        return add;
      })());
  };
  draw();
  return box;
}

/**
 * Read-only value (computed fields).
 * @param {string} label
 * @param {string} value
 */
export function readout(label, value) {
  return h('div', { class: 'ed-row ed-ro' }, h('span', { class: 'ed-ro-l' }, label), h('span', { class: 'ed-ro-v' }, value));
}
