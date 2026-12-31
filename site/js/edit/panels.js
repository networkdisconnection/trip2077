// The editor's tabs. What can be edited follows README 網頁編輯: trip basics; each day's
// theme, out / back times and budget; timeline items (add, delete, move up / down, every
// field); places (every text, category, photos, estimated position, position by
// dragging on the map); flight and stay cards; checklist items. Counts, dates, weekdays and
// totals are computed (derive.js) and only shown.
import { extLink, fill, h } from '../dom.js';
import { MODES } from '../icons.js';
import { fmt, gmaps, imgSrc } from '../util.js';
import { derive, rowsTotal } from '../derive.js';
import { dayLegs, isRail } from '../legs.js';
import { STATIONS } from '../stations.js';
import { ApiError, listRevisions, revisionData } from '../api.js';
import { checkRow, dayShift, flag, lines, num, readout, row, select, text, time, timeDay, tuples } from './fields.js';
import { cardList, confirmButton, fileStamp, miniButton, moveItem, openCard, shortTime } from './ui.js';
import { pickPosition } from './mappick.js';
import { addPhoto } from './photos.js';

/** @typedef {import('../types.js').Trip} Trip */
/** @typedef {import('../types.js').RawDay} RawDay */
/** @typedef {import('../types.js').RawItem} RawItem */
/** @typedef {import('../types.js').RawPlace} RawPlace */
/** @typedef {import('../types.js').AirportEnd} AirportEnd */
/** @typedef {import('../types.js').TodoItem} TodoItem */
/** @typedef {import('../types.js').TodoGroup} TodoGroup */
/** @typedef {import('../types.js').Revision} Revision */
/** @typedef {import('../dom.js').Child} Child */
/** @typedef {import('./fields.js').Obj} Obj */
/** @typedef {import('./fields.js').Options} Options */

/** @typedef {'meta' | 'days' | 'places' | 'cards' | 'todo' | 'history'} TabId */

/**
 * What a tab gets from the editor.
 * @typedef {object} Ctx
 * @property {Trip} draft                     the data being edited (controls write into it)
 * @property {Trip} saved                     as last saved
 * @property {Record<string, string | number>} sub  the tab's own state (selected day, place …)
 * @property {() => void} changed             a value changed
 * @property {() => void} rerender            the structure changed: rebuild the tab
 * @property {(text: string, kind?: 'ok' | 'err' | 'info', ...extra: Child[]) => void} say
 * @property {(note: string, data?: Trip) => Promise<void>} save
 * @property {(data: Trip) => void} replaceDraft
 * @property {(on: boolean) => void} collapse  fold the editor away (map picking)
 * @property {(data: Trip) => Promise<{ errors: string[], warnings: string[] }>} validate
 * @property {(name: string, text: string) => void} download
 */

/**
 * Typed data seen as a plain record, for the generic controls in fields.js.
 * @param {object} x
 * @returns {Obj}
 */
const o = (x) => /** @type {Obj} */ (x);

/**
 * @param {string} title
 * @param {...Child} body
 */
const section = (title, ...body) => h('section', { class: 'ed-sec' }, h('h3', null, title), ...body);

/** @param {unknown} err */
function errMsg(err) {
  if (err instanceof ApiError) {
    if (err.kind === 'auth') return '登入已過期，請重新登入後再試';
    if (err.kind === 'forbidden') return '伺服器拒絕了（沒有權限，或不在家中區網）';
    if (err.kind === 'network') return err.message;
    return `${err.message}（${err.status}）`;
  }
  return err instanceof Error ? err.message : String(err);
}

/**
 * @param {Trip} t
 * @returns {Options}
 */
const catOptions = (t) => t.categories.map((c) => [c.id, `${c.zh} ${c.en}`]);

/** @type {Options} */
const MODE_OPTIONS = Object.entries(MODES).map(([k, m]) => [k, m.label === k ? k : `${m.label}（${k}）`]);

/**
 * The stations of one system, in line order: 'E4 Asok', 'BL23 QSNCC（Queen Sirikit …）'.
 * @param {import('../types.js').RailSys} sys
 * @returns {Options}
 */
const stationOptions = (sys) => Object.entries(STATIONS).filter(([, s]) => s.sys === sys)
  .map(([id, s]) => [id, `${id.toUpperCase()} ${s.short ? `${s.short}（${s.name}）` : s.name}`]);

/**
 * Drop boarding / alighting stations that no longer fit the mode.
 * @param {Obj} x
 * @param {string} m
 */
function fitStations(x, m) {
  for (const key of ['fromSt', 'toSt']) {
    const id = x[key];
    if (typeof id === 'string' && (!isRail(/** @type {import('../types.js').Mode} */ (m)) || STATIONS[id]?.sys !== m)) delete x[key];
  }
}

/** @type {Record<string, string>} */
const ENDS_BY = { field: '出發地／目的地欄位', before: '前一個地點', after: '下一個地點', station: '車站', move: '下一段交通的起點' };

/**
 * Where a move starts and ends, as the route planner sees it (site/js/legs.js).
 * @param {Trip} t
 * @param {RawDay} d
 * @param {number} idx
 */
function endsText(t, d, idx) {
  const leg = dayLegs(t.places, d.items, d.n).legs.find((l) => l.idx === idx);
  if (!leg) return '';
  /** @param {import('../types.js').LegPoint | null} p @param {string | null} by */
  const end = (p, by) => (p ? `${p.name}（${ENDS_BY[by || ''] || '自動'}）` : '不知道');
  let why = '存檔後幾分鐘內算好路線（地圖、交通卡的「參考」）';
  if (!leg.profile) why = '這種交通方式不算路線，地圖畫示意弧線';
  else if (leg.profile === 'rail' && (!leg.fromSt || !leg.toSt)) why = '選好上車站和下車站才會算路線';
  else if (!leg.spec) why = '起點或終點不知道（或太近），不算路線';
  return `${end(leg.a, leg.aBy)} → ${end(leg.b, leg.bBy)}。${why}`;
}

/**
 * @param {Trip} t
 * @returns {Options}
 */
const cityOptions = (t) => Object.entries(t.cities).map(([k, c]) => [k, `${c.zh} ${k}`]);

/**
 * Every place, by name.
 * @param {Trip} t
 * @returns {Options}
 */
function placeOptions(t) {
  /** @type {Options} */
  const list = Object.entries(t.places).map(([id, p]) => [id, p.zh && !p.name.includes(p.zh) ? `${p.name}・${p.zh}` : p.name]);
  return list.sort((a, b) => a[1].localeCompare(b[1], 'zh-Hant'));
}

/** Focus the first field of the last card (one that was just added). */
function focusLast() {
  requestAnimationFrame(() => {
    const el = document.querySelector('#editor .ed-cards > li:last-child .ed-card-body :is(input, select, textarea)');
    if (el instanceof HTMLElement) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center' }); }
  });
}

/* ------------------------------------------------------------ 基本 */

/** @param {Ctx} ctx */
function meta(ctx) {
  const m = ctx.draft.meta;
  const b = m.budget;
  const auto = h('div', { class: 'ed-auto' });
  const drawAuto = () => {
    const d = derive(ctx.draft).meta;
    const db = d.budget;
    fill(auto,
      readout('日期', `${d.start} – ${d.end}`),
      readout('天數', `${d.days} 天 ${d.nights} 夜`),
      readout('出發', d.depart),
      readout('回程起飛', d.returnDepart),
      readout('回程抵達', d.returnArrive),
      readout('當地預算', `${fmt(db.localThb)} 泰銖 × ${db.rate} = ${fmt(db.localTwd)} 台幣`),
      readout('總計', `${fmt(db.totalTwd)} 台幣・剩 ${fmt(db.leftTwd)}`));
  };
  const changed = () => { ctx.changed(); drawAuto(); };
  drawAuto();
  return [
    section('旅程',
      text(o(m), 'title', { label: '大標題' }, changed),
      text(o(m), 'kicker', { label: '標題上方的小字' }, changed),
      text(o(m), 'occasion', { label: '場合（日期磚下方）' }, changed),
      text(o(m), 'sub', { label: '副標題' }, changed),
      text(o(m), 'route', { label: '路線', hint: '例如 TPE ⇄ BKK' }, changed),
      lines(o(m), 'sources', { label: '資料來源（頁尾）' }, changed)),
    section('路線估算',
      h('p', { class: 'ed-hint' }, 'BTS、MRT、ARL 的時間用這兩個數字估算（地圖上的路線、交通卡的「參考」時間；手冊的時間照舊）。'),
      ctx.draft.map.rail
        ? [num(o(ctx.draft.map.rail), 'station', { label: '每站幾分鐘', min: 0.5 }, changed), num(o(ctx.draft.map.rail), 'transfer', { label: '每次轉乘幾分鐘', min: 0 }, changed)]
        : h('p', { class: 'ed-hint' }, '資料裡還沒有軌道時間（map.rail），先用每站 2 分、轉乘 5 分。')),
    section('預算',
      num(o(b), 'twd', { label: '總預算（台幣）', int: true, min: 0 }, changed),
      num(o(b), 'rate', { label: '匯率：1 泰銖＝？台幣', min: 0 }, changed),
      num(o(b), 'prepaidTwd', { label: '已預付（台幣）', int: true, min: 0 }, changed),
      text(o(b), 'prepaidNote', { label: '預付包含' }, changed),
      text(o(b), 'note', { label: '預算說明', area: true }, changed)),
    section('自動計算',
      h('p', { class: 'ed-hint' }, '天數、日期、星期、出發與回程時間（來自機票）、每日預算合計和總表會在儲存時自動算好，不能直接改。'),
      auto),
  ];
}

/* ------------------------------------------------------------ 每日 */

/** @type {Record<RawItem['k'], string>} */
const KIND = { stop: '地點', move: '交通', note: '備註', alert: '提醒' };

/** @param {Ctx} ctx */
function days(ctx) {
  const list = ctx.draft.days;
  let n = Number(ctx.sub.day) || 1;
  if (n < 1 || n > list.length) n = 1;
  const d = list[n - 1];
  const pick = h('div', { class: 'ed-daypick', role: 'group', 'aria-label': '選擇要編輯的日期' },
    list.map((x, i) => {
      const b = h('button', { class: 'ed-day', type: 'button', 'aria-pressed': String(i + 1 === n), 'aria-label': `${x.date} ${x.tab}` },
        h('b', null, x.date.slice(8)), h('small', null, x.dow));
      b.addEventListener('click', () => { ctx.sub.day = i + 1; ctx.rerender(); });
      return b;
    }));
  const c = ctx.changed;
  return [
    pick,
    section(`第 ${n} 天・${d.date} ${d.dow}`,
      text(o(d), 'tab', { label: '分頁標題', hint: '日期分頁上的短標題' }, c),
      text(o(d), 'title', { label: '主題' }, c),
      text(o(d), 'tag', { label: '標籤（選填）', optional: true }, c),
      text(o(d), 'route', { label: '路線' }, c),
      text(o(d), 'note', { label: '當天提醒（選填）', optional: true, area: true }, c),
      h('div', { class: 'ed-grid2' },
        timeDay(o(d), 'out', '出門', c),
        text(o(d), 'outL', { label: '出門的說明' }, c),
        timeDay(o(d), 'back', '回飯店', c),
        text(o(d), 'backL', { label: '回飯店的說明' }, c))),
    budgetSection(ctx, d),
    section(`時間軸（${d.items.length} 項）`, itemsList(ctx, d)),
  ];
}

/**
 * @param {Ctx} ctx
 * @param {RawDay} d
 */
function budgetSection(ctx, d) {
  const bud = d.budget;
  if (!bud) {
    const add = h('button', { class: 'btn', type: 'button' }, h('span', { class: 'cjk' }, '＋ 加上當日預算'));
    add.addEventListener('click', () => { d.budget = { total: 0, rows: [['', '', 0]] }; ctx.changed(); ctx.rerender(); });
    return section('當日預算', h('p', { class: 'ed-hint' }, '這天沒有列當日預算。'), add);
  }
  const total = h('span', { class: 'ed-ro-v' });
  const drawTotal = () => { total.textContent = `฿${fmt(rowsTotal(bud.rows))}`; };
  drawTotal();
  const c = () => { ctx.changed(); drawTotal(); };
  return section('當日預算',
    tuples(bud.rows, { label: '明細（泰銖）', cols: [{ label: '類別', type: 'text' }, { label: '項目', type: 'text' }, { label: '金額', type: 'int' }], blank: () => ['', '', 0], addLabel: '新增一列' }, c),
    h('div', { class: 'ed-row ed-ro' }, h('span', { class: 'ed-ro-l' }, '合計（自動）'), total),
    text(o(bud), 'note', { label: '預算說明（選填）', optional: true }, c),
    confirmButton('移除當日預算', () => { d.budget = null; ctx.changed(); ctx.rerender(); }, { confirm: '再按一次移除' }));
}

/**
 * @param {RawItem['k']} k
 * @returns {RawItem}
 */
function newItem(k) {
  if (k === 'move') return { k: 'move', m: 'WALK', h: '' };
  if (k === 'alert') return { k: 'alert', h: '', list: [] };
  if (k === 'note') return { k: 'note', h: '' };
  return { k: 'stop', h: '' };
}

/**
 * Change an item's kind in place: keep what both kinds share, drop the rest, in the usual
 * key order (t, dd, tz, k, …).
 * @param {Obj} x
 * @param {string} k
 */
function convertItem(x, k) {
  const keep = { ...x };
  for (const key of Object.keys(x)) delete x[key];
  if (k !== 'alert') for (const key of ['t', 'dd', 'tz']) if (keep[key] !== undefined) x[key] = keep[key];
  x.k = k;
  if (k === 'move') x.m = 'WALK';
  if ((k === 'stop' || k === 'note') && keep.p) x.p = keep.p;
  x.h = typeof keep.h === 'string' ? keep.h : '';
  if (k === 'alert') x.list = typeof keep.d === 'string' && keep.d ? [keep.d] : Array.isArray(keep.list) ? keep.list : [];
  else if (typeof keep.d === 'string' && keep.d) x.d = keep.d;
  else if (Array.isArray(keep.list) && keep.list.length) x.d = keep.list.join('；');
  if ((k === 'stop' || k === 'move') && keep.cost) x.cost = keep.cost;
}

/**
 * @param {Ctx} ctx
 * @param {RawDay} d
 */
function itemsList(ctx, d) {
  /** @param {RawItem} it */
  const summary = (it) => [
    h('span', { class: 'ed-t' }, it.k === 'alert' ? '' : it.t || '··:··', it.k !== 'alert' && it.dd ? h('sup', null, it.dd > 0 ? '+1' : '−1') : null),
    h('span', { class: `ed-k k-${it.k}` }, KIND[it.k]),
    h('span', { class: 'ed-h' }, it.h || '（還沒填標題）'),
  ];
  const list = cardList(d.items, { name: '項目', summary, body: (it, i, refresh) => itemFields(ctx, it, refresh, d, i), changed: ctx.changed, rerender: ctx.rerender });
  /** @type {RawItem['k'][]} */
  const kinds = ['stop', 'move', 'note', 'alert'];
  const adds = h('div', { class: 'ed-acts' }, kinds.map((k) => {
    const b = h('button', { class: 'btn', type: 'button' }, h('span', { class: 'cjk' }, `＋ ${KIND[k]}`));
    b.addEventListener('click', () => {
      const it = newItem(k);
      d.items.push(it);
      openCard(it);
      ctx.changed();
      ctx.rerender();
      focusLast();
    });
    return b;
  }));
  return [list, h('p', { class: 'ed-hint' }, '新項目加在最後，再用 ↑ ↓ 移到正確位置。'), adds];
}

/**
 * @param {Obj} x
 * @param {() => void} c
 */
const tzField = (x, c) => text(x, 'tz', { label: '時區（選填）', optional: true, pattern: '[+\\-][0-9]{2}:[0-9]{2}', hint: '只有不是泰國時間（+07:00）才要填，例如台灣 +08:00' }, c);

/**
 * @param {Ctx} ctx
 * @param {RawItem} it
 * @param {() => void} refresh
 * @param {RawDay} d    the item's day
 * @param {number} idx  its place in the day
 * @returns {Child}
 */
function itemFields(ctx, it, refresh, d, idx) {
  const x = o(it);
  const c = () => { ctx.changed(); refresh(); };
  const kind = select(x, 'k', { label: '類型', options: [['stop', '地點'], ['move', '交通'], ['note', '備註'], ['alert', '提醒']] }, c, (v) => { convertItem(x, v); ctx.changed(); ctx.rerender(); });
  if (it.k === 'alert') return [kind, text(x, 'h', { label: '標題' }, c), lines(x, 'list', { label: '提醒內容' }, c)];
  const places = placeOptions(ctx.draft);
  const common = [
    kind,
    h('div', { class: 'ed-grid2' }, time(x, 't', { label: '時間（選填）', optional: true }, c), dayShift(x, c)),
    text(x, 'h', { label: '標題' }, c),
    text(x, 'd', { label: '說明（選填）', optional: true, area: true }, c),
  ];
  if (it.k === 'stop') {
    return [...common,
      select(x, 'p', { label: '地點（選填）', options: places, optional: '（沒有對應的地點）' }, c),
      select(x, 'cat', { label: '分類（選填）', options: catOptions(ctx.draft), optional: '（用地點的分類）' }, c),
      text(x, 'stay', { label: '停留時間（選填）', optional: true, hint: '例如 1.5H' }, c),
      text(x, 'cost', { label: '費用（選填）', optional: true }, c),
      tzField(x, c)];
  }
  if (it.k === 'move') {
    const ends = h('p', { class: 'ed-hint ed-ends' });
    const drawEnds = () => fill(ends, '路線：', endsText(ctx.draft, d, idx));
    const ce = () => { c(); drawEnds(); };
    drawEnds();
    const sys = isRail(it.m) ? it.m : null;
    return [...common,
      select(x, 'm', { label: '交通方式', options: MODE_OPTIONS }, c, (v) => { fitStations(x, v); ctx.rerender(); }),
      sys ? h('div', { class: 'ed-grid2' },
        select(x, 'fromSt', { label: '上車站', options: stationOptions(sys), optional: '（選車站）' }, ce),
        select(x, 'toSt', { label: '下車站', options: stationOptions(sys), optional: '（選車站）' }, ce)) : null,
      text(x, 'dur', { label: '交通時間（選填）', optional: true, hint: '手冊寫的時間；網站另外算的只當「參考」' }, c),
      text(x, 'cost', { label: '費用（選填）', optional: true }, c),
      select(x, 'from', { label: '出發地（選填）', options: places, optional: '（不指定：前一個地點）' }, ce),
      select(x, 'to', { label: '目的地（選填）', options: places, optional: '（不指定：下一個地點）' }, ce),
      ends,
      tzField(x, c)];
  }
  return [...common, select(x, 'p', { label: '地點（選填）', options: places, optional: '（不指定）' }, c), tzField(x, c)];
}

/* ------------------------------------------------------------ 地點 */

/** @param {Ctx} ctx */
function places(ctx) {
  const P = ctx.draft.places;
  const sel = typeof ctx.sub.place === 'string' && Object.hasOwn(P, ctx.sub.place) ? ctx.sub.place : '';
  const search = h('input', { type: 'search', placeholder: '名稱、中文名或 id', autocomplete: 'off' });
  search.value = typeof ctx.sub.pq === 'string' ? ctx.sub.pq : '';
  const listBox = h('ul', { class: 'ed-plist' });
  const draw = () => {
    const needle = search.value.trim().toLowerCase();
    const ids = Object.keys(P).filter((id) => !needle || `${id} ${P[id].name} ${P[id].zh}`.toLowerCase().includes(needle));
    fill(listBox, ids.map((id) => {
      const b = h('button', { class: 'ed-pbtn', type: 'button', 'aria-pressed': String(id === sel) }, h('b', null, P[id].name), P[id].zh ? h('small', null, P[id].zh) : null);
      b.addEventListener('click', () => { ctx.sub.place = id; ctx.rerender(); });
      return h('li', null, b);
    }));
  };
  search.addEventListener('input', () => { ctx.sub.pq = search.value; draw(); });
  draw();
  const chooser = h('details', { class: 'ed-chooser', open: !sel },
    h('summary', null, `選擇地點（共 ${Object.keys(P).length} 個）`), row('搜尋', search), listBox);
  return [sel ? placeForm(ctx, sel) : h('p', { class: 'ed-hint' }, '選一個地點，編輯名稱、地址、說明、Google Maps 搜尋文字、照片和位置。'), chooser];
}

/**
 * @param {Ctx} ctx
 * @param {string} id
 */
function placeForm(ctx, id) {
  const p = ctx.draft.places[id];
  const x = o(p);
  const c = ctx.changed;
  const gm = extLink(gmaps(p.q), { class: 'btn ghost' }, 'GOOGLE MAPS ↗');
  return section(`${p.name}${p.zh && !p.name.includes(p.zh) ? `・${p.zh}` : ''}`,
    h('p', { class: 'ed-hint' }, `id：${id}`),
    text(x, 'name', { label: '名稱', hint: '日誌裡手打的店名（標題、說明、預算）不會跟著改' }, c),
    text(x, 'zh', { label: '中文名稱或說明' }, c),
    select(x, 'cat', { label: '分類', options: catOptions(ctx.draft) }, c),
    text(x, 'area', { label: '區域' }, c),
    text(x, 'addr', { label: '地址', optional: true, hint: '顯示在日誌的「詳情」、地點資料庫和地圖上的小卡' }, c),
    text(x, 'q', { label: 'Google Maps 搜尋文字', hint: '網站上的 Google Maps 按鈕用這段文字搜尋。寫「店名, 地址」通常最準：改完按下面的按鈕試一次，直接打開那家店就對了' }, () => { c(); gm.setAttribute('href', gmaps(p.q)); }),
    h('div', { class: 'ed-acts' }, gm),
    lines(x, 'access', { label: '怎麼去', optional: true }, c),
    text(x, 'rec', { label: '推薦', optional: true, area: true }, c),
    text(x, 'cost', { label: '費用', optional: true }, c),
    lines(x, 'tips', { label: '提醒', optional: true }, c),
    positionBlock(ctx, id),
    photosBlock(ctx, p));
}

/**
 * Position: numbers, or dragging a marker on the map. Either one clears 估計位置.
 * @param {Ctx} ctx
 * @param {string} id
 */
function positionBlock(ctx, id) {
  const P = ctx.draft.places;
  const p = P[id];
  if (p.within) return readout('位置', `跟著「${P[p.within]?.name || p.within}」的標記`);
  if (p.offmap) return readout('位置', '不在泰國地圖範圍');
  const approxRow = flag(o(p), 'approx', { label: '估計位置（地圖和卡片會標「≈ 估計位置」）' }, ctx.changed);
  const approxBox = approxRow.querySelector('input');
  const lat = h('input', { type: 'number', step: 'any', inputmode: 'decimal' });
  const lng = h('input', { type: 'number', step: 'any', inputmode: 'decimal' });
  lat.value = p.ll ? String(p.ll[1]) : '';
  lng.value = p.ll ? String(p.ll[0]) : '';
  const typed = () => {
    const a = Number(lat.value);
    const b = Number(lng.value);
    if (lat.value === '' || lng.value === '' || !Number.isFinite(a) || !Number.isFinite(b)) return;
    p.ll = [b, a];
    delete p.approx; // a position set by hand is no longer an estimate
    if (approxBox instanceof HTMLInputElement) approxBox.checked = false;
    ctx.changed();
  };
  lat.addEventListener('input', typed);
  lng.addEventListener('input', typed);
  const pick = h('button', { class: 'btn y', type: 'button' }, h('span', { class: 'cjk' }, p.ll ? '在地圖上拖曳調整' : '在地圖上放置'));
  pick.addEventListener('click', async () => {
    ctx.collapse(true);
    try {
      const r = await pickPosition(p.name, p.ll || null);
      if (r) {
        p.ll = r;
        delete p.approx;
        ctx.changed();
        ctx.say(`已更新「${p.name}」的位置，估計位置已取消。按「儲存」後才會生效。`, 'ok');
      }
    } catch (err) {
      ctx.say(`地圖無法使用：${errMsg(err)}`, 'err');
    } finally {
      ctx.collapse(false);
      ctx.rerender();
    }
  });
  return h('div', { class: 'ed-pos' },
    h('p', { class: 'ed-sub' }, '位置'),
    h('div', { class: 'ed-grid2' }, row('緯度', lat), row('經度', lng)),
    h('div', { class: 'ed-acts' }, pick),
    approxRow);
}

/**
 * @param {Ctx} ctx
 * @param {RawPlace} p
 */
function photosBlock(ctx, p) {
  const box = h('div', { class: 'ed-photos' });
  const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true });
  const upload = row('上傳照片', file, '會先轉正、縮到寬 1200 px（直的照片 1200×1600，特別長的圖高度最多 2400 px；瀏覽器能存 WebP 就存 WebP，iPhone 的 Safari 存成 JPEG），拍攝位置等資訊都會去掉；每張不能超過 5 MB。');
  const draw = () => {
    const imgs = p.img || [];
    fill(box,
      h('p', { class: 'ed-sub' }, `照片（${imgs.length}）`),
      imgs.length
        ? h('ol', { class: 'ed-thumbs' }, imgs.map((name, i) => h('li', null,
          h('img', { src: imgSrc(name), alt: `${p.name} 第 ${i + 1} 張`, loading: 'lazy', decoding: 'async' }),
          h('div', { class: 'ed-acts' },
            miniButton('↑', `第 ${i + 1} 張往前`, () => { if (p.img && moveItem(p.img, i, -1)) { ctx.changed(); draw(); } }, i === 0),
            miniButton('↓', `第 ${i + 1} 張往後`, () => { if (p.img && moveItem(p.img, i, 1)) { ctx.changed(); draw(); } }, i === imgs.length - 1),
            confirmButton('✕', () => {
              p.img?.splice(i, 1);
              if (p.img && !p.img.length) delete p.img;
              ctx.changed();
              draw();
            }, { aria: `移除第 ${i + 1} 張`, confirm: '確定移除' })))))
        : h('p', { class: 'ed-hint' }, '還沒有照片。'),
      upload);
  };
  file.addEventListener('change', async () => {
    const files = [...(file.files || [])];
    file.value = '';
    for (const [i, f] of files.entries()) {
      ctx.say(`照片處理中（${i + 1}/${files.length}）…`);
      try {
        const path = await addPhoto(f);
        (p.img ||= []).push(path);
        ctx.changed();
      } catch (err) {
        ctx.say(`照片上傳失敗：${errMsg(err)}`, 'err');
        draw();
        return;
      }
    }
    draw();
    if (files.length) ctx.say(`已上傳 ${files.length} 張照片。按「儲存」後才會出現在網站上。`, 'ok');
  });
  draw();
  return box;
}

/* ------------------------------------------------------------ 票卡・住宿 */

/**
 * 'YYYY.MM.DD' edited with a date picker.
 * @param {Obj} x
 * @param {string} key
 * @param {string} label
 * @param {() => void} c
 */
function dateDots(x, key, label, c) {
  const el = h('input', { type: 'date' });
  el.value = typeof x[key] === 'string' ? String(x[key]).replaceAll('.', '-') : '';
  el.addEventListener('input', () => { x[key] = el.value.replaceAll('-', '.'); c(); });
  return row(label, el, '星期會自動算');
}

/**
 * @param {AirportEnd} e
 * @param {string} label
 * @param {() => void} c
 * @param {boolean} arrival
 */
function airportEnd(e, label, c, arrival) {
  const x = o(e);
  /** @param {string} v */
  const upper = (v) => v.toUpperCase().trim();
  const plus = arrival ? h('input', { type: 'checkbox', checked: e.plus === '+1' }) : null;
  plus?.addEventListener('change', () => {
    if (plus.checked) e.plus = '+1';
    else delete e.plus;
    c();
  });
  return h('fieldset', { class: 'ed-fs' }, h('legend', null, label),
    h('div', { class: 'ed-grid2' },
      text(x, 'code', { label: '機場代碼', pattern: '[A-Z]{3}', fromInput: upper }, c),
      text(x, 'term', { label: '航廈（選填）', optional: true, pattern: 'T[0-9]', fromInput: upper }, c),
      text(x, 'city', { label: '城市' }, c),
      time(x, 'time', { label: '當地時間' }, c)),
    plus ? checkRow(plus, '隔天抵達（+1）') : null,
    text(x, 'place', { label: '地點說明' }, c));
}

/** @param {Ctx} ctx */
function cards(ctx) {
  const t = ctx.draft;
  const c = ctx.changed;
  return [
    ...t.flights.map((f) => section(`${f.zh}・${f.label}`,
      text(o(f), 'label', { label: '英文標籤' }, c),
      text(o(f), 'zh', { label: '中文標籤' }, c),
      text(o(f), 'code', { label: '航班', pattern: '[A-Z0-9]{2}[0-9]{3,4}', fromInput: (v) => v.toUpperCase().replace(/\s/g, '') }, c),
      text(o(f), 'airline', { label: '航空公司' }, c),
      dateDots(o(f), 'date', '日期', c),
      text(o(f), 'dur', { label: '飛行時間' }, c),
      airportEnd(f.from, '出發', c, false),
      airportEnd(f.to, '抵達', c, true),
      tuples(f.details, { label: '細節', cols: [{ label: '項目', type: 'text' }, { label: '內容', type: 'text' }], blank: () => ['', ''], addLabel: '新增一列' }, c))),
    ...t.stays.map((id) => {
      const s = t.stayInfo[id];
      const x = o(s);
      return section(`住宿：${t.places[id]?.name || id}`,
        select(x, 'city', { label: '城市', options: cityOptions(t) }, c),
        text(x, 'dates', { label: '日期' }, c),
        num(x, 'nights', { label: '晚數', int: true, min: 1, hint: '各住宿加起來要等於旅程的晚數' }, c),
        h('div', { class: 'ed-grid2' }, text(x, 'checkin', { label: 'Check-in' }, c), text(x, 'checkout', { label: 'Check-out' }, c)),
        text(x, 'room', { label: '房型' }, c),
        text(x, 'breakfast', { label: '早餐' }, c),
        lines(x, 'facilities', { label: '設施' }, c),
        lines(x, 'notes', { label: '備註' }, c));
    }),
  ];
}

/* ------------------------------------------------------------ 待辦 */

/**
 * A new checklist id: its ticks are stored under it, so it never changes afterwards.
 * @param {Trip} t
 */
function newTodoId(t) {
  const used = new Set(t.todo.flatMap((s) => s.groups.flatMap((g) => g.items.map((i) => i.id))));
  for (;;) {
    const id = `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6) || '0'}`;
    if (!used.has(id)) return id;
  }
}

/**
 * @param {Ctx} ctx
 * @param {TodoItem} it
 */
function linksField(ctx, it) {
  if (!it.links) {
    const add = h('button', { class: 'btn ghost', type: 'button' }, h('span', { class: 'cjk' }, '＋ 加上連結'));
    add.addEventListener('click', () => { it.links = [['', 'https://']]; ctx.changed(); ctx.rerender(); });
    return add;
  }
  const links = it.links;
  return tuples(links, { label: '連結', cols: [{ label: '名稱', type: 'text' }, { label: '網址 https://', type: 'url' }], blank: () => ['', 'https://'], addLabel: '新增連結' }, () => {
    ctx.changed();
    if (!links.length) { delete it.links; ctx.rerender(); }
  });
}

/**
 * @param {Ctx} ctx
 * @param {TodoItem} it
 * @param {() => void} refresh
 * @returns {Child}
 */
function todoFields(ctx, it, refresh) {
  const x = o(it);
  const c = () => { ctx.changed(); refresh(); };
  return [
    text(x, 't', { label: '待辦內容', area: true }, c),
    text(x, 'ref', { label: '手冊頁碼（選填）', optional: true, hint: '例如 P20' }, c),
    text(x, 'n', { label: '補充說明（選填）', optional: true }, c),
    linksField(ctx, it),
    h('p', { class: 'ed-hint' }, `id：${it.id}（勾選狀態用它記錄，改文字或順序都不會跑掉）`),
  ];
}

/** @param {Ctx} ctx */
function todo(ctx) {
  return ctx.draft.todo.map((sec) => section(`${sec.title}・${sec.en}`,
    sec.groups.map((g) => {
      const add = h('button', { class: 'btn', type: 'button' }, h('span', { class: 'cjk' }, '＋ 新增待辦'));
      add.addEventListener('click', () => {
        /** @type {TodoItem} */
        const it = { id: newTodoId(ctx.draft), t: '' };
        g.items.push(it);
        openCard(it);
        ctx.changed();
        ctx.rerender();
      });
      return h('div', { class: 'ed-group' },
        h('h4', { class: 'ed-sub' }, g.h || '（沒有分組標題）', g.tag ? ` // ${g.tag}` : ''),
        cardList(g.items, {
          name: '待辦',
          summary: (it) => h('span', { class: 'ed-h' }, it.t || '（還沒填內容）'),
          body: (it, _i, refresh) => todoFields(ctx, it, refresh),
          changed: ctx.changed,
          rerender: ctx.rerender,
        }),
        add);
    })));
}

/* ------------------------------------------------------------ 版本 */

/**
 * @param {unknown} v
 * @returns {v is Trip}
 */
const isTripShape = (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && 'meta' in v && 'days' in v && 'places' in v;

/**
 * @param {Ctx} ctx
 * @param {Revision} r
 */
async function restore(ctx, r) {
  try {
    ctx.say('讀取舊版本…');
    const data = await revisionData(r.id);
    if (!isTripShape(data)) throw new Error('舊版本的資料格式不符');
    await ctx.save(`還原前（改回 ${shortTime(r.savedAt || r.created)} 的版本）`, data);
  } catch (err) {
    ctx.say(`還原失敗：${errMsg(err)}`, 'err');
  }
}

/** @param {Ctx} ctx */
function history(ctx) {
  const revs = h('div', { class: 'ed-revs' }, h('p', { class: 'ed-hint' }, '載入中…'));
  listRevisions().then((list) => {
    fill(revs, list.length
      ? h('ol', { class: 'ed-revlist' }, list.map((r) => h('li', null,
        h('div', null,
          h('b', null, `${shortTime(r.savedAt || r.created)} 的版本`),
          h('small', null, `${r.note || '儲存前'}・${shortTime(r.created)} 被取代`)),
        confirmButton('還原', () => { restore(ctx, r); }, { cls: '', confirm: '再按一次還原' }))))
      : h('p', { class: 'ed-hint' }, '還沒有舊版本。每次儲存，前一版會留在這裡（最多 50 版）。'));
  }).catch((err) => fill(revs, h('p', { class: 'ed-err' }, `版本清單載入失敗：${errMsg(err)}`)));

  const exp = h('button', { class: 'btn', type: 'button' }, h('span', { class: 'cjk' }, '匯出 JSON'));
  exp.addEventListener('click', () => {
    ctx.download(`trip-${fileStamp()}.json`, `${JSON.stringify(derive(ctx.draft), null, 2)}\n`);
  });
  const file = h('input', { type: 'file', accept: 'application/json,.json' });
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      if (!isTripShape(parsed)) throw new Error('不是行程資料');
      const next = derive(parsed);
      const { errors } = await ctx.validate(next);
      if (errors.length) {
        ctx.say(`${f.name} 沒有載入，有 ${errors.length} 個問題：`, 'err', h('ul', null, errors.slice(0, 12).map((e) => h('li', null, e))));
        return;
      }
      ctx.replaceDraft(next);
      ctx.say(`已載入 ${f.name}。目前只改了編輯中的草稿，按「儲存」才會送出。`, 'ok');
    } catch (err) {
      ctx.say(`匯入失敗：${err instanceof SyntaxError ? '不是有效的 JSON' : errMsg(err)}`, 'err');
    }
  });
  const discard = confirmButton('放棄所有未儲存的變更', () => {
    ctx.replaceDraft(JSON.parse(JSON.stringify(ctx.saved)));
    ctx.say('已放棄未儲存的變更。', 'ok');
  }, { confirm: '再按一次放棄' });
  return [
    section('舊版本',
      h('p', { class: 'ed-hint' }, '還原會把那一版存成目前的版本（目前的版本也會先留在這裡）；還沒儲存的變更會放棄。'),
      revs),
    section('匯出・匯入',
      h('div', { class: 'ed-acts' }, exp),
      row('匯入 JSON', file, '先用和儲存時相同的規則檢查（住宿電話在儲存時由伺服器檢查）；通過後只取代草稿，按「儲存」才會送出。')),
    section('草稿', discard),
  ];
}

/** @type {Record<TabId, (ctx: Ctx) => Child>} */
export const PANELS = { meta, days, places, cards, todo, history };
