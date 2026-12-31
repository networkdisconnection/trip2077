// Validates seed/trip.json (the last export of the PocketBase trip record): JSON Schema
// (ajv, draft 2020-12), the cross-checks and privacy scan shared with the editor and
// PocketBase (site/js/check.js), and the checks that need the files. Exit code 1 on any error.
// Usage: node tools/validate-data.mjs [file]      default: seed/trip.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { checkTrip, schemaMessages } from '../site/js/check.js';
import { derive } from '../site/js/derive.js';
import { pbLib } from './pb-lib.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const schema = JSON.parse(fs.readFileSync(path.join(root, 'schema/trip.schema.json'), 'utf8'));
// PocketBase's own files (never served): the hotels' approved phone numbers, and gpsIn, the check
// the server runs on uploaded photos
const { PRIVATE_PHONES: privatePhones } = pbLib(root, 'private');
const { gpsIn } = pbLib(root, 'photo');

/**
 * Rows of a CSV file (RFC 4180: quoted fields may hold commas, quotes and line breaks), as objects
 * keyed by the header row.
 * @param {string} text
 * @returns {Record<string, string>[]}
 */
function parseCsv(text) {
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
}

/**
 * Problems found in trip data: schema, cross-checks, then the files it points to.
 * @param {unknown} trip
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function validate(trip) {
  const ajv = new Ajv2020({ allErrors: true, strict: true, discriminator: true });
  addFormats(ajv);
  const valid = ajv.compile(schema);
  if (!valid(trip)) return { errors: schemaMessages(valid.errors ?? []), warnings: [] };
  const { errors, warnings } = checkTrip(trip, { privatePhones });
  // derived fields must already be what derive() computes
  if (JSON.stringify(derive(trip)) !== JSON.stringify(trip)) errors.push('自動計算的欄位（天數、星期、預算合計、出發與回程時間）和資料不一致');
  // photos in site/img/ (uploaded ones live in PocketBase; tools/export-trip.mjs checks those)
  for (const [id, p] of Object.entries(trip.places)) {
    for (const img of p.img ?? []) {
      if (!img.startsWith('/api/') && !fs.existsSync(path.join(root, 'site/img', `${img}.webp`))) errors.push(`地點 ${id}：site/img/${img}.webp 不存在`);
    }
  }
  // Every photo in site/img/ has its rights on record (IMAGE_RIGHTS_REGISTER.csv): a row in
  // IMAGE_RIGHTS_REGISTER.csv rated low risk and not taken down, and, when its licence asks for
  // credit, an entry in site/data/credits.json (the footer's IMAGE CREDITS)
  const register = parseCsv(fs.readFileSync(path.join(root, 'IMAGE_RIGHTS_REGISTER.csv'), 'utf8').replace(/^\uFEFF/, ''));
  /** @type {{ img: string }[]} */
  const credits = JSON.parse(fs.readFileSync(path.join(root, 'site/data/credits.json'), 'utf8'));
  for (const f of fs.readdirSync(path.join(root, 'site/img'))) {
    const row = register.find((r) => r.relative_path === `site/img/${f}` && !r.recommended_action.startsWith('已下架'));
    if (!row) errors.push(`site/img/${f}：IMAGE_RIGHTS_REGISTER.csv 沒有這張照片的來源與授權紀錄`);
    else if (row.risk_level !== '低') errors.push(`site/img/${f}：清冊上的風險是「${row.risk_level}」，不能放在網站上`);
    else if (row.attribution_required === '是' && !credits.some((c) => `${c.img}.webp` === f)) errors.push(`site/img/${f}：授權要求署名，但 site/data/credits.json 沒有它`);
  }
  for (const c of credits) if (!fs.existsSync(path.join(root, 'site/img', `${c.img}.webp`))) errors.push(`site/data/credits.json：site/img/${c.img}.webp 不存在`);
  // Every image the site serves must not say where it was taken (photos are public)
  for (const f of [...fs.readdirSync(path.join(root, 'site/img')).map((x) => `img/${x}`), 'og.png']) {
    const why = gpsIn(fs.readFileSync(path.join(root, 'site', f)));
    if (why) errors.push(`site/${f}：${why}，請先去掉位置資訊`);
  }
  // The emergency numbers are also written into index.html (shown when no trip data can be
  // loaded at all), in Chinese and in Thai (README 語言): both copies must say the same thing as
  // the data and its Thai translation (site/data/i18n-th.json).
  const html = fs.readFileSync(path.join(root, 'site/index.html'), 'utf8');
  const th = JSON.parse(fs.readFileSync(path.join(root, 'site/data/i18n-th.json'), 'utf8'));
  const block = /<div class="sos" id="sos">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
  const two = '<span data-l="zh">([^<]+)<\\/span><span data-l="th" lang="th">([^<]+)<\\/span>';
  const entry = new RegExp(`<a class="frame[^"]*" href="tel:([^"]+)"><b>([^<]+)<\\/b><span>${two}<\\/span>(?:<small>${two}<\\/small>)?<\\/a>`, 'g');
  const nb = (/** @type {string | undefined} */ v) => v?.replaceAll('&nbsp;', ' ');
  const inHtml = [...block.matchAll(entry)].map((m) => ({ tel: m[1], n: nb(m[2]), l: nb(m[3]), s: nb(m[5]), thL: nb(m[4]), thS: nb(m[6]) }));
  const want = trip.emergency.map((x) => ({ tel: x.n.replace(/[\s-]/g, ''), n: x.n, l: x.l, s: x.s, thL: th[x.l], thS: x.s ? th[x.s] : undefined }));
  if (JSON.stringify(inHtml) !== JSON.stringify(want)) errors.push(`index.html 的緊急電話 ${JSON.stringify(inHtml)} 和資料（含泰文翻譯）的 ${JSON.stringify(want)} 不一致`);
  return { errors, warnings };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const file = path.resolve(root, process.argv[2] || 'seed/trip.json');
  const { errors, warnings } = validate(JSON.parse(fs.readFileSync(file, 'utf8')));
  for (const w of warnings) console.warn(`WARN  ${w}`);
  for (const e of errors) console.error(`ERROR ${e}`);
  console.log(`${path.relative(root, file)}: ${errors.length} error(s), ${warnings.length} warning(s)`);
  process.exit(errors.length ? 1 : 0);
}
