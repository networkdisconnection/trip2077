// The site's error pages (README 錯誤頁): site/errors/<code>.html from one template and the copy
// below, and the JSON templates nginx uses for the rarer errors under /api/ (api-4xx.json,
// api-5xx.json: the status is filled in by nginx's sub_filter, so it stays the real one).
// nginx serves them only through error_page (location /errors/ is internal) and fills
// __TRIP2077_TRACE__ with the request's $request_id: the only thing on a page that is not fixed.
// Nothing about the request (address, query, headers, IP) and nothing about the server is shown.
// Usage: node tools/build-errors.mjs [--check]      --check: exit 1 if site/errors/ is stale
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = path.join(root, 'site/errors');
const check = process.argv.includes('--check');

/** code, tag, Chinese title, Chinese line, English line, Thai line (README 語言: the pages have no script, so all three show) */
const PAGES = [
  ['400', 'BAD SIGNAL', '訊號格式錯誤', '這個請求讀不懂，回到行程重新出發。', 'This request could not be read.', 'อ่านคำขอนี้ไม่ออก กลับไปเริ่มที่ทริปใหม่'],
  ['403', 'ACCESS DENIED', '權限不足', '這個區塊不對外開放。', 'This sector is closed.', 'ส่วนนี้ไม่เปิดให้คนภายนอก'],
  ['404', 'SIGNAL LOST', '這個座標不在地圖上', '找不到這一頁：也許已經移走，也許從來不在這裡。', 'These coordinates are not on the map.', 'ไม่พบหน้านี้: อาจถูกย้ายไปแล้ว หรือไม่เคยอยู่ที่นี่'],
  ['405', 'WRONG PROTOCOL', '操作方式不對', '這個網址不接受這種請求。', 'This address does not take that kind of request.', 'ที่อยู่นี้ไม่รับคำขอแบบนี้'],
  ['413', 'PAYLOAD OVERLOAD', '傳輸量超過上限', '送來的資料太大，節點收不下。', 'Too much data for this node.', 'ข้อมูลที่ส่งมาใหญ่เกินไป โหนดรับไม่ไหว'],
  ['414', 'ADDRESS OVERFLOW', '座標太長', '網址長到讀不進來。', 'The address is too long to read.', 'ที่อยู่ยาวเกินกว่าจะอ่านได้'],
  ['429', 'COOLDOWN', '系統過熱，等一下再試', '請求太密集，系統正在降溫，稍候再試。', 'Too many requests: the system is cooling down.', 'คำขอถี่เกินไป ระบบกำลังลดความร้อน รอสักครู่แล้วลองใหม่'],
  ['500', 'CORE FAULT', '核心故障', '系統內部出了問題，稍後再試。', 'Something broke inside. Try again later.', 'ระบบภายในมีปัญหา โปรดลองใหม่ภายหลัง'],
  ['502', 'UPSTREAM OFFLINE', '中繼節點斷線', '後端節點沒有回應，行程資料暫時讀不到。', 'The relay node is not answering.', 'โหนดหลังบ้านไม่ตอบสนอง ยังอ่านข้อมูลทริปไม่ได้ชั่วคราว'],
  ['503', 'MAINTENANCE', '節點維護中', '系統正在維護，稍後再回來。', 'This node is under maintenance. Come back later.', 'ระบบกำลังปรับปรุง โปรดกลับมาใหม่ภายหลัง'],
  ['504', 'UPSTREAM OFFLINE', '中繼節點逾時', '後端節點太久沒有回應，稍後再試。', 'The relay node took too long to answer.', 'โหนดหลังบ้านตอบช้าเกินไป โปรดลองใหม่ภายหลัง'],
];

/** @param {string[]} p */
const page = ([code, tag, zhTitle, zh, en, th]) => `<!DOCTYPE html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="dark">
<title>TRIP2077 // ${code} ${tag}</title>
<!-- tools/build-errors.mjs writes this page: do not edit by hand (README 錯誤頁) -->
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/vendor/fonts/fonts.css">
<link rel="stylesheet" href="/css/errors.css">
</head>
<body>
<main class="err">
  <p class="hud">TRIP2077 // ERROR · NODE STATUS</p>
  <h1><span class="code" data-code="${code}">${code}</span><span class="tag">${tag} <span class="slash">//</span> ${zhTitle}</span></h1>
  <p class="zh">${zh}</p>
  <p class="th" lang="th">${th}</p>
  <p class="en" lang="en">${en}</p>
  <p class="back"><a href="/">回到行程 <span lang="th">กลับไปที่ทริป</span> <span lang="en">BACK TO THE ITINERARY</span></a></p>
  <p class="trace">TRACE <code>__TRIP2077_TRACE__</code></p>
</main>
</body>
</html>
`;

// PocketBase's error shape; the status is nginx's $status (sub_filter), so a 416 says 416
const json = (message) => `{"data":{},"message":"${message}","status":"__TRIP2077_STATUS__"}`;
/** @type {Record<string, string>} */
const want = Object.fromEntries([
  ...PAGES.map((p) => [`${p[0]}.html`, page(p)]),
  ['api-4xx.json', json('Something went wrong while processing your request.')],
  ['api-5xx.json', json('Something went wrong while processing your request.')],
]);

let stale = 0;
fs.mkdirSync(dir, { recursive: true });
for (const [name, body] of Object.entries(want)) {
  const file = path.join(dir, name);
  const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (have === body) continue;
  stale += 1;
  if (check) console.error(`site/errors/${name} is stale: run npm run build:errors`);
  else fs.writeFileSync(file, body);
}
const extra = fs.readdirSync(dir).filter((f) => !want[f]);
for (const f of extra) { stale += 1; console.error(`site/errors/${f} is not one of tools/build-errors.mjs's files`); }
console.log(`site/errors: ${Object.keys(want).length} files${check ? (stale ? `, ${stale} stale` : ', up to date') : stale ? `, ${stale} written` : ', unchanged'}`);
process.exit(check && stale ? 1 : 0);
