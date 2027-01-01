# 使用

English: [english.md](english.md)

## 網頁編輯

登入後打開頁尾的 EDIT MODE：每天的主題和時間軸、地點（名稱、地址、怎麼去、費用、照片、地圖上的位置）、機票、住宿、待辦都能改。天數、星期、預算合計這些自動算。

- 按「儲存」才送出。送出前網頁先檢查一次，PocketBase 收到再用同一套規則檢查一次。
- 另一台裝置先存了，就不會覆蓋：畫面會告訴你，內容留著，可以先匯出草稿。
- 每次存檔前的版本都留著（最近 50 版），在「版本」分頁還原。
- 照片在瀏覽器裡縮小並重新編碼，拍攝位置不會留下；伺服器也會拒絕帶 GPS 位置的照片。
- 護照號碼、訂位代號、卡號、密碼這類字存不進去；地點的電話只能是 `PUBLIC_PHONES` 裡查得到來源的商家電話。

## 公開版

沒登入的人只拿得到伺服器已經遮好的資料，不是網頁把它藏起來而已。

- 住宿的名稱、地址、電話、位置和日期，航班號、航空公司、起降時間，都在 PocketBase 送出之前拿掉或換成 █（`pb_hooks/lib/public.js`）。
- 起點或終點離住宿 300 公尺以內的路線，整段不給訪客。
- 新的資料來源沒有特別開放就是不公開。改了 collection 的規則、欄位或 API，就跑 `npm run audit:public`（見 [ci.md](ci.md)）。
- 你什麼時候出門、去哪裡，訪客仍然看得到。不想讓人知道行程，就不要公開網址。

## 語言

右上角的按鈕切換中文和泰文，也可以用 `?lang=th`、`?lang=zh`。介面的泰文在 `site/js/i18n-th.js`，行程的泰文在 `site/data/i18n-th.json`（訪客拿得到，所以只有公開版的字）和 `seed/trip.json` 的 `i18n.th`（只有登入後才有的字）。缺翻譯時 `npm run i18n` 會列出來，`node tools/i18n.mjs --list` 只印缺的字串。

## 離線

用 HTTPS 開過一次之後，沒有網路也打得開：最後一份行程、看過的地圖和照片都在（`site/sw.js`）。有新版本時下面會出現「重新整理」，不會自己換掉。改了 `site/` 裡的任何檔案都要跑 `npm run build:sw`。

## 路線

- 走路和開車：FOSSGIS 的 OSRM，每秒最多一個請求，由伺服器先算好存起來，每 5 分鐘補算新的。想用自己的伺服器，在 `.env` 設 `ROUTES_URL`（路徑同樣是 `/routed-foot`、`/routed-car`）。
- 軌道：BTS、MRT、機場快線的路線圖由 `tools/build-rail.mjs` 用 OpenStreetMap 產生，時間用每站 2 分、轉乘 5 分估算。更新：`npm run build:rail -- --fetch`，再 `npm run build:validator`、`npm run build:sw`。
- 登入後地圖上有路線規劃和地點搜尋。搜尋問 OpenStreetMap 的 Nominatim，只在按下「搜尋」時送出；要換自己的，設 `SEARCH_URL`。
- `docker compose exec pocketbase /pb/pocketbase trip-routes report` 列出每一段算出來的時間，和行程寫的差很多的列在最後。

## GPS

可以接一個 GPS 接收端，登入後在地圖上看到手機目前的位置和今天的軌跡。沒有接收端就不顯示，其他功能不受影響。

接收端要在 Docker 網路 `gps-link` 上用 `gps` 這個名字回應 `GET http://gps:8098/pos`，並檢查 `Authorization: Bearer <POS_TOKEN>`（同一個值放在這裡的 `.env`）。回應是 `{ "lat", "lon", "acc", "tst", "track": [[lon, lat], …] }`，`tst` 是 Unix 秒。範例在 `tools/ci/stub.mjs`。
