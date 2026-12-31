// Rules for the trip data that JSON Schema cannot express: cross-references, dates, sums and
// privacy. One module for every place that checks the data:
//   - the editor, before it sends a save
//   - tools/validate-data.mjs (npm run check), which adds the checks that need the files
//   - PocketBase, before it stores a save (pb_hooks/lib/trip-check.js bundles this file)
// No DOM or Node APIs here.
import { AIRPORT_TZ, dayDiff, dowOf, flightTime, rowsTotal } from './derive.js';
import { STATIONS } from './stations.js';
import { PUBLIC_PHONES } from './config.js';

/** @typedef {import('./types.js').Trip} Trip */
/** @typedef {import('./types.js').RawItem} RawItem */

/**
 * Place ids an item refers to.
 * @param {RawItem} it
 * @returns {string[]}
 */
function placeRefs(it) {
  if (it.k === 'move') return [it.from, it.to].filter((x) => typeof x === 'string');
  if (it.k === 'alert') return [];
  return it.p ? [it.p] : [];
}

/**
 * Boarding and alighting stations: required for BTS, MRT and ARL, on that system, not the
 * same; no stations on other modes.
 * @param {import('./types.js').RawMove} it
 * @returns {string[]}
 */
function stationErrors(it) {
  const rail = it.m === 'BTS' || it.m === 'MRT' || it.m === 'ARL';
  /** @type {string[]} */
  const out = [];
  for (const [key, label] of /** @type {const} */ ([['fromSt', '上車站'], ['toSt', '下車站']])) {
    const id = it[key];
    if (id === undefined) {
      if (rail) out.push(`${it.m} 要選${label}`);
    } else if (!rail) {
      out.push(`只有 BTS、MRT、ARL 可以填${label}`);
    } else if (!Object.hasOwn(STATIONS, id)) {
      out.push(`${label}「${id}」不存在`);
    } else if (STATIONS[id].sys !== it.m) {
      out.push(`${label} ${STATIONS[id].name}（${id}）是 ${STATIONS[id].sys} 的車站，不是 ${it.m}`);
    }
  }
  if (rail && it.fromSt && it.fromSt === it.toSt) out.push('上車站和下車站是同一站');
  return out;
}

/**
 * Cross-checks and the privacy scan. Expects data that already passed the JSON Schema.
 * @param {Trip} data
 * @param {{ privatePhones?: Record<string, string> | null }} [opts]  privatePhones: the hotels'
 *   approved numbers (pb_hooks/lib/private.js: PocketBase and the tools); left out in the
 *   browser, where the hotels' numbers are PocketBase's to check
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function checkTrip(data, opts = {}) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];
  /** @param {string} m */
  const fail = (m) => { errors.push(m); };
  const { meta, places, days, categories, stays, stayInfo, flights, todo } = data;
  /** @param {string} id */
  const has = (id) => Object.hasOwn(places, id);

  // trip times: from the flight cards, in order
  if (!(Date.parse(meta.depart) < Date.parse(meta.returnDepart) && Date.parse(meta.returnDepart) < Date.parse(meta.returnArrive))) {
    fail('旅程時間：出發、回程起飛、回程抵達的先後順序不對');
  }
  const out = flights.find((f) => f.dir === 'out');
  const ret = flights.find((f) => f.dir === 'ret');
  if (!out || !ret) fail('機票：要有一張去程（out）和一張回程（ret）');
  for (const f of flights) {
    for (const end of [f.from, f.to]) if (!AIRPORT_TZ[end.code]) fail(`機票 ${f.code}：不知道機場 ${end.code} 的時區（derive.js 的 AIRPORT_TZ）`);
    const dow = dowOf(f.date.replaceAll('.', '-'));
    if (f.dow !== dow) fail(`機票 ${f.code}：星期寫 ${f.dow}，日曆是 ${dow}`);
  }
  /**
   * @param {string | null} t
   * @param {string} stored
   */
  const sameTime = (t, stored) => t !== null && Date.parse(t) === Date.parse(stored);
  if (out && !sameTime(flightTime(out.date, out.from), meta.depart)) fail(`旅程的出發時間 ${meta.depart} 和去程機票不一致`);
  if (ret && !sameTime(flightTime(ret.date, ret.from), meta.returnDepart)) fail(`旅程的回程起飛時間 ${meta.returnDepart} 和回程機票不一致`);
  if (ret && !sameTime(flightTime(ret.date, ret.to), meta.returnArrive)) fail(`旅程的回程抵達時間 ${meta.returnArrive} 和回程機票不一致`);

  // days: numbering, consecutive dates, weekdays, references, budget
  days.forEach((d, i) => {
    const where = `第 ${i + 1} 天`;
    if (d.n !== i + 1) fail(`${where}：編號是 ${d.n}，應該是 ${i + 1}`);
    const dow = dowOf(d.date);
    if (d.dow !== dow) fail(`${where}（${d.date}）：星期寫 ${d.dow}，日曆是 ${dow}`);
    if (i > 0 && dayDiff(days[i - 1].date, d.date) !== 1) fail(`${where}：${d.date} 不是前一天 ${days[i - 1].date} 的隔天`);
    if (d.base && !stays.includes(d.base)) fail(`${where}：住宿「${d.base}」不在住宿清單裡`);
    if (d.wx && !data.weather[d.city]) fail(`${where}：有天氣資料，但沒有 ${d.city} 的天氣說明`);
    if (d.budget) {
      const sum = rowsTotal(d.budget.rows);
      if (sum !== d.budget.total) fail(`${where}：預算明細加總 ${sum}，合計卻寫 ${d.budget.total}`);
    }
    let prev = -Infinity;
    d.items.forEach((it, j) => {
      const w = `${where}第 ${j + 1} 項`;
      for (const id of placeRefs(it)) if (!has(id)) fail(`${w}：地點「${id}」不存在`);
      if (it.k === 'stop' && it.cat && !categories.some((c) => c.id === it.cat)) fail(`${w}：分類「${it.cat}」不存在`);
      if (it.k === 'move') for (const msg of stationErrors(it)) fail(`${w}（${it.h}）：${msg}`);
      if (it.k !== 'alert' && it.t) {
        const at = Date.parse(`${d.date}T${it.t}:00${it.tz || d.tz || '+07:00'}`) + (it.dd || 0) * 86400000;
        if (at < prev) warnings.push(`${w}（${it.t} ${it.h}）：時間比前一項早`);
        prev = at;
      }
    });
  });
  if (days[0].date !== meta.start) fail(`旅程開始日 ${meta.start} 和第 1 天 ${days[0].date} 不一致`);
  if (days[days.length - 1].date !== meta.end) fail(`旅程結束日 ${meta.end} 和最後一天 ${days[days.length - 1].date} 不一致`);
  if (meta.days !== days.length) fail(`旅程天數寫 ${meta.days}，實際有 ${days.length} 天`);
  if (meta.nights !== days.length - 1) fail(`旅程晚數寫 ${meta.nights}，應該是 ${days.length - 1}`);
  const stayNights = stays.reduce((s, id) => s + (stayInfo[id]?.nights ?? 0), 0);
  if (stayNights !== meta.nights) fail(`住宿晚數加總 ${stayNights}，和旅程的 ${meta.nights} 晚不一致`);

  // budget summary
  const b = meta.budget;
  const dayThb = days.reduce((s, d) => s + (d.budget?.total ?? 0), 0);
  if (dayThb !== b.localThb) fail(`預算：每日合計加起來 ${dayThb} 泰銖，總表寫 ${b.localThb}`);
  if (Math.round(b.localThb * b.rate) !== b.localTwd) fail(`預算：${b.localThb} × ${b.rate} 不等於 ${b.localTwd} 台幣`);
  if (b.prepaidTwd + b.localTwd !== b.totalTwd) fail('預算：預付＋當地不等於總計');
  if (b.twd - b.totalTwd !== b.leftTwd) fail('預算：預算減總計不等於剩餘');

  // places and stays
  const catIds = new Set(categories.map((c) => c.id));
  if (catIds.size !== categories.length) fail('分類：有重複的 id');
  for (const [id, p] of Object.entries(places)) {
    if (!catIds.has(p.cat)) fail(`地點 ${id}：分類「${p.cat}」不存在`);
    if (p.within && (!has(p.within) || places[p.within].within)) fail(`地點 ${id}：within「${p.within}」必須是最上層的地點`);
    if (p.ll && !p.offmap) {
      const [lng, lat] = p.ll;
      if (lng < 97.3 || lng > 105.7 || lat < 5.6 || lat > 20.5) fail(`地點 ${id}：座標 ${p.ll.join(', ')} 不在泰國`);
    }
    for (const n of p.refDays ?? []) if (n > days.length) fail(`地點 ${id}：refDays 的第 ${n} 天不存在`);
  }
  for (const id of stays) {
    if (!has(id)) fail(`住宿清單：「${id}」不是地點`);
    if (!stayInfo[id]) fail(`住宿清單：「${id}」沒有住宿卡`);
  }
  for (const id of Object.keys(stayInfo)) if (!stays.includes(id)) fail(`住宿卡 ${id} 不在住宿清單裡`);

  // checklist ids: the ticks in each browser are stored under them
  const ids = todo.flatMap((s) => s.groups.flatMap((g) => g.items.map((x) => x.id)));
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) fail(`待辦：id「${id}」重複`);

  errors.push(...privacy(data, opts.privatePhones ?? null));
  return { errors, warnings };
}

/**
 * README 公開版: no passport numbers, booking codes, payment info or door codes on the site, and
 * no third-party contact details: a phone number is allowed only as a verified public business
 * number (config.js PUBLIC_PHONES; a hotel's in privatePhones) or an emergency number.
 * @param {Trip} data
 * @param {Record<string, string> | null} [privatePhones]  the hotels' approved numbers; null: the
 *   browser, which has no such list (PocketBase checks the hotels' numbers on every save)
 * @returns {string[]}
 */
export function privacy(data, privatePhones = null) {
  /** @type {string[]} */
  const errors = [];
  const raw = JSON.stringify(data);
  for (const m of raw.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)) errors.push(`隱私：不能放 email「${m[0]}」`);
  for (const m of raw.matchAll(/\b(?:\d[ -]?){13,19}\b/g)) errors.push(`隱私：像卡號的數字「${m[0]}」`);
  for (const m of raw.matchAll(/(?:護照|passport)[^"]{0,12}?\b[A-Z0-9]{8,9}\b/gi)) errors.push(`隱私：像護照號碼「${m[0]}」`);
  for (const m of raw.matchAll(/(?:訂位|訂房|booking|PNR|confirmation)[^"]{0,16}?\b(?=[A-Z0-9]*\d)[A-Z0-9]{5,10}\b/gi)) errors.push(`隱私：像訂位代號「${m[0]}」`);
  for (const m of raw.matchAll(/(?:密碼|password|door code|PIN)[^"]{0,8}?\b\d{4,8}\b/gi)) errors.push(`隱私：像密碼「${m[0]}」`);
  // the hotels and the places inside them: visitors never get their numbers (pb_hooks/lib/public.js)
  const stays = new Set(data.stays);
  const atStay = (/** @type {string} */ id) => stays.has(id) || stays.has(data.places[id]?.within ?? '');
  /** @type {string[]} */
  const stayPhones = [];
  for (const [id, p] of Object.entries(data.places)) {
    if (!p.phone || Object.hasOwn(PUBLIC_PHONES, p.phone)) continue;
    if (atStay(id)) {
      stayPhones.push(p.phone);
      if (privatePhones === null || Object.hasOwn(privatePhones, p.phone)) continue;
      errors.push(`隱私：住宿電話不在核准清單：${id} 的 ${p.phone}（要用的話，先把查得到的公開來源記進 pb_hooks/lib/private.js）`);
      continue;
    }
    errors.push(`隱私：地點 ${id} 的電話 ${p.phone} 不是查證過的公開商家電話（要用的話先把來源記進 site/js/config.js 的 PUBLIC_PHONES）`);
  }
  // phone numbers written into any text (a hotel's own number too, once approved as above)
  const approved = privatePhones === null ? stayPhones : Object.keys(privatePhones);
  const allowed = new Set([...Object.keys(PUBLIC_PHONES), ...approved, ...data.emergency.flatMap((e) => [e.n, e.s ?? ''])].map((n) => n.replace(/\D/g, '')));
  for (const m of raw.matchAll(/(?:\+\d{1,3}[ -]?\d{1,4}(?:[ -]?\d{2,4}){2,4}|\b0[689]\d[ -]?\d{3}[ -]?\d{4}\b)/g)) {
    if (!allowed.has(m[0].replace(/\D/g, ''))) errors.push(`隱私：文字裡有電話號碼「${m[0]}」（只能放查證過的公開商家電話或緊急電話）`);
  }
  return errors;
}

/**
 * Readable messages for JSON Schema errors (Ajv's error objects).
 * @param {{ instancePath: string, keyword: string, message?: string, params: Record<string, unknown> }[]} list
 * @returns {string[]}
 */
export function schemaMessages(list) {
  return list.map((e) => {
    const p = e.params;
    const at = where(e.instancePath);
    switch (e.keyword) {
      case 'required': return `${at}：缺少「${String(p.missingProperty)}」`;
      case 'additionalProperties': return `${at}：不認得的欄位「${String(p.additionalProperty)}」`;
      case 'minLength': return `${at}：不能空白`;
      case 'minItems': return `${at}：至少要 ${String(p.limit)} 項`;
      case 'type': return `${at}：應該是 ${String(p.type)}`;
      case 'enum': return `${at}：只能是 ${(Array.isArray(p.allowedValues) ? p.allowedValues : []).join('、')}`;
      case 'const': return `${at}：只能是 ${JSON.stringify(p.allowedValue)}`;
      case 'pattern': case 'format': return `${at}：格式不對`;
      case 'discriminator': return `${at}：項目類型 k 不對`;
      case 'minimum': case 'maximum': return `${at}：數值超出範圍（${e.message ?? ''}）`;
      default: return `${at}：${e.message ?? e.keyword}`;
    }
  });
}

/** A place's fields as the editor names them (edit/panels.js placeForm). @type {Record<string, string>} */
const PLACE_FIELDS = { name: '名稱', zh: '中文名稱或說明', cat: '分類', area: '區域', addr: '地址', q: 'Google Maps 搜尋文字', access: '怎麼去', rec: '推薦', cost: '費用', tips: '提醒', ll: '位置', img: '照片' };

/**
 * '/days/3/items/2/t' → '第 4 天第 3 項 t'; '/places/arun/name' → '地點 arun 的名稱'
 * @param {string} path  JSON Pointer
 */
export function where(path) {
  const seg = path.split('/').slice(1).map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'));
  if (!seg.length) return '整份資料';
  const out = [];
  let i = 0;
  if (seg[0] === 'days' && seg.length > 1) {
    out.push(`第 ${Number(seg[1]) + 1} 天`);
    i = 2;
    if (seg[2] === 'items' && seg.length > 3) { out.push(`第 ${Number(seg[3]) + 1} 項`); i = 4; }
  } else if (seg[0] === 'places' && seg.length > 1) {
    const field = Object.hasOwn(PLACE_FIELDS, seg[2] ?? '') ? PLACE_FIELDS[seg[2]] : '';
    out.push(`地點 ${seg[1]}${field ? ` 的${field}` : ''}`);
    i = field ? 3 : 2;
  } else if (seg[0] === 'flights' && seg.length > 1) {
    out.push(seg[1] === '0' ? '去程機票' : seg[1] === '1' ? '回程機票' : `機票 ${seg[1]}`);
    i = 2;
  } else if (seg[0] === 'stayInfo' && seg.length > 1) {
    out.push(`住宿卡 ${seg[1]}`);
    i = 2;
  }
  const rest = seg.slice(i).join('.');
  return [out.join(''), rest].filter(Boolean).join(' ') || seg.join('.');
}
