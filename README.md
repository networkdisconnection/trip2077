# trip2077

[中文](#中文) · [English](#english)

![CI](https://github.com/networkdisconnection/trip2077/actions/workflows/ci.yml/badge.svg)

---

## 中文

一個人旅行用的行程網站，放在自己的機器上（Raspberry Pi 也可以）。每天的時間軸、地圖、地點資料、出發前待辦和緊急電話都在同一頁；登入後直接在網頁上改行程；沒登入的人看到的是遮掉住宿和航班的版本，所以可以把網址傳給家人看。有繁體中文和泰文。

**這個 repo 裡的行程是虛構的**：2030 年、曼谷和芭達雅、五天四夜，飯店和航班都不存在。景點、車站和地圖資料是真的。目前只支援泰國（座標檢查、曼谷的捷運路線、地點搜尋都限定泰國）。

- 網站是純 HTML、CSS 和 JavaScript，沒有框架，也不用建置。
- 行程存在 [PocketBase](https://pocketbase.io/)（整份行程一筆 JSON），nginx 提供網頁、把 `/api/` 轉給它。
- 地圖是 MapLibre GL JS 加 [OpenFreeMap](https://openfreemap.org/)；走路和開車的路線問 [FOSSGIS 的 OSRM](https://routing.openstreetmap.de/)，BTS、MRT 和機場快線用 OpenStreetMap 的資料在自己的機器上算。
- 兩個容器都不是 root、檔案系統唯讀、拿掉所有特權；網頁的 CSP 不允許行內程式和樣式。

### 啟動

需要 Docker 和 Compose（2.24 以上）、一個 Linux 主機（arm64 或 amd64）。

```sh
git clone https://github.com/networkdisconnection/trip2077.git && cd trip2077
mkdir -p pb_data        # 要屬於 uid 1000；不是的話改 compose.yaml 的 user:，或 sudo chown 1000:1000 pb_data
docker compose up -d --build
docker compose exec pocketbase /pb/pocketbase trip-import /pb/seed/trip.json
```

用同一個區網的電腦或手機打開 `http://<主機的區網 IP>:2077`，就會看到訪客的版本。

接著建立帳號（密碼不要寫進檔案或 commit）：

1. **superuser**（只用在後台）：執行 `docker compose logs pocketbase | grep pbinstall`，把印出來的網址裡的 `http://0.0.0.0:8090` 換成 `http://<主機的區網 IP>:2077`，用瀏覽器打開，設定 email 和密碼。網址有時效，過期就 `docker compose restart pocketbase` 再拿一次。
2. **editor**（用來登入網站）：後台 `/_/` → Collections → editors → New record。
3. 回到網站，按頁尾的 LOGIN，用 editor 的帳號登入。

**改成自己的行程以後，請把你的 repo 設成私有。** `seed/trip.json` 會有你住哪裡、什麼時候不在家。

要換成自己的地方：

| 檔案 | 內容 |
|---|---|
| `seed/trip.json` | 行程。可以在網頁上改好再匯出（見「匯出與備份」） |
| `pb_hooks/lib/private.js` | 只有伺服器知道的字：住宿的電話、飯店和航空公司的簡稱、飯店名的泰文拼法 |
| `site/js/config.js` | Turnstile 的 site key、可以公開的商家電話 |
| `compose.yaml` | 對外的 port、`TURNSTILE_HOSTNAMES`（你的網域） |
| `nginx/trip2077.conf`、`pb_hooks/lib/turnstile.js`、`pb_migrations/1793923200_trip_editor.js`（`superuserIPs`） | 家裡的網段。預設 `192.168.0.0/16` 都算家裡；用 `10.` 開頭的網路，要在第一次啟動之前改好這三個地方 |
| `site/index.html`、`site/manifest.webmanifest`、`site/og.png` | 標題、連結預覽 |
| `site/.well-known/security.txt`、`site/security-policy.html` | 你的聯絡信箱和網域 |

### 網頁編輯

登入後打開頁尾的 EDIT MODE：每天的主題和時間軸、地點（名稱、地址、怎麼去、費用、照片、地圖上的位置）、機票、住宿、待辦都能改。天數、星期、預算合計這些自動算。

- 按「儲存」才送出。送出前網頁先檢查一次，PocketBase 收到再用同一套規則檢查一次。
- 另一台裝置先存了，就不會覆蓋：畫面會告訴你，內容留著，可以先匯出草稿。
- 每次存檔前的版本都留著（最近 50 版），在「版本」分頁還原。
- 照片在瀏覽器裡縮小並重新編碼，拍攝位置不會留下；伺服器也會拒絕帶 GPS 位置的照片。
- 護照號碼、訂位代號、卡號、密碼這類字存不進去；地點的電話只能是 `PUBLIC_PHONES` 裡查得到來源的商家電話。

### 公開版

沒登入的人只拿得到伺服器已經遮好的資料，不是網頁把它藏起來而已。

- 住宿的名稱、地址、電話、位置和日期，航班號、航空公司、起降時間，都在 PocketBase 送出之前拿掉或換成 █（`pb_hooks/lib/public.js`）。
- 起點或終點離住宿 300 公尺以內的路線，整段不給訪客。
- 新的資料來源沒有特別開放就是不公開。改了 collection 的規則、欄位或 API，就跑 `npm run audit:public`（見「檢查」）。
- 你什麼時候出門、去哪裡，訪客仍然看得到。不想讓人知道行程，就不要公開網址。

### 語言

右上角的按鈕切換中文和泰文，也可以用 `?lang=th`、`?lang=zh`。介面的泰文在 `site/js/i18n-th.js`，行程的泰文在 `site/data/i18n-th.json`（訪客拿得到，所以只有公開版的字）和 `seed/trip.json` 的 `i18n.th`（只有登入後才有的字）。缺翻譯時 `npm run i18n` 會列出來，`node tools/i18n.mjs --list` 只印缺的字串。

### 離線

用 HTTPS 開過一次之後，沒有網路也打得開：最後一份行程、看過的地圖和照片都在（`site/sw.js`）。有新版本時下面會出現「重新整理」，不會自己換掉。改了 `site/` 裡的任何檔案都要跑 `npm run build:sw`。

### 路線

- 走路和開車：FOSSGIS 的 OSRM，每秒最多一個請求，由伺服器先算好存起來，每 5 分鐘補算新的。想用自己的伺服器，在 `.env` 設 `ROUTES_URL`（路徑同樣是 `/routed-foot`、`/routed-car`）。
- 軌道：BTS、MRT、機場快線的路線圖由 `tools/build-rail.mjs` 用 OpenStreetMap 產生，時間用每站 2 分、轉乘 5 分估算。更新：`npm run build:rail -- --fetch`，再 `npm run build:validator`、`npm run build:sw`。
- 登入後地圖上有路線規劃和地點搜尋。搜尋問 OpenStreetMap 的 Nominatim，只在按下「搜尋」時送出；要換自己的，設 `SEARCH_URL`。
- `docker compose exec pocketbase /pb/pocketbase trip-routes report` 列出每一段算出來的時間，和行程寫的差很多的列在最後。

### GPS

可以接一個 GPS 接收端，登入後在地圖上看到手機目前的位置和今天的軌跡。沒有接收端就不顯示，其他功能不受影響。

接收端要在 Docker 網路 `gps-link` 上用 `gps` 這個名字回應 `GET http://gps:8098/pos`，並檢查 `Authorization: Bearer <POS_TOKEN>`（同一個值放在這裡的 `.env`）。回應是 `{ "lat", "lon", "acc", "tst", "track": [[lon, lat], …] }`，`tst` 是 Unix 秒。範例在 `tools/ci/stub.mjs`。

### 匯出與備份

```sh
docker compose exec pocketbase /pb/pocketbase trip-export
docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":/work -w /work node:26.15.1-alpine sh -c 'npm ci --ignore-scripts && npm run export'
```

會把 PocketBase 裡的行程寫回 `seed/trip.json`（完整版，有住宿和航班）。反過來用 `trip-import`；匯入前的版本會留著。PocketBase 每天 02:00 自動備份到 `pb_data/backups/`，留 7 份；馬上備份一次：`trip-backup`。備份請另外複製到別的機器。

### 檢查

GitHub 上每次 push 都會跑 `tools/ci/run.sh`，在自己的電腦上也是同一支：

```sh
tools/ci/run.sh checks   # 程式、型別、網頁、行程資料、翻譯、產生的檔案、套件、有沒有秘密
tools/ci/run.sh stack    # 真的把網站啟動起來測（獨立的網路和名稱，不影響正在用的網站）
```

`stack` 會匯入行程再匯出比對，用訪客和編輯者的身分測 API，在每個回應裡找住宿和航班（`npm run audit:public`），再用真的瀏覽器打開網頁、切換語言、登入、改一個地址並存檔。路線、搜尋和 GPS 用替身（`tools/ci/stub.mjs`），不會去打擾外面的服務。

也可以只跑一項，例如 `npm run lint`、`typecheck`、`data`、`public`、`i18n`（全部是 `npm run check`），在暫時的 Node 容器裡：

```sh
docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":/work -w /work node:26.15.1-alpine sh -c 'npm ci --ignore-scripts && npm run check'
```

自己的網站要檢查訪客讀得到什麼（從容器裡跑，nginx 才會把它當成外面的人）：

```sh
docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":/work -w /work node:26.15.1-alpine npm run -s audit:public -- http://<主機的區網 IP>:2077
```

### 安全設定

- 家裡以外的人只能送網站自己會送的請求（`nginx/trip2077.conf` 的 `$trip_api_site`），其他 `/api/` 一律回「不存在」；後台 `/_/` 和 superuser 只在家裡的網路能用。
- 從外面登入要先通過 Cloudflare Turnstile：在 Cloudflare 後台建一個 widget，site key 放 `site/js/config.js`，secret 放 `.env` 的 `TURNSTILE_SECRET`，網域放 `compose.yaml` 的 `TURNSTILE_HOSTNAMES`。Turnstile 沒設好就不能從外面登入，在家裡照常。
- 公開網址建議用 Cloudflare Tunnel，不要在路由器開 port。nginx 只相信從通道位址（`10.207.77.1`，`compose.yaml` 固定的網段）來的 `CF-Connecting-IP`；改了網段，`nginx/trip2077.conf` 要一起改。
- `.env` 不進 git，用 `read -rsp` 輸入，不要貼在指令裡：`read -rsp 'secret: ' S && printf 'TURNSTILE_SECRET=%s\n' "$S" >> .env && unset S && chmod 600 .env`，再 `docker compose up -d`。

### 錯誤頁

404、403、429、502 等錯誤有自己的頁面（`site/errors/`，中文、泰文、英文），PocketBase 停掉時網站照樣打得開。頁面由 `tools/build-errors.mjs` 產生，改了要跑 `npm run build:errors`。

### 升級

nginx、PocketBase 和基底映像的版本都釘住，不會自己換。

- nginx：改 `compose.yaml` 的 tag 和 digest，`docker compose pull web && docker compose up -d web`。
- PocketBase：改 `pocketbase/Dockerfile` 的 `PB_VERSION` 和兩個 `PB_SHA256_…`（官方 checksums.txt 裡有）、`compose.yaml` 的映像名稱，先 `trip-backup`，再 `docker compose build pocketbase && docker compose up -d pocketbase`。Alpine 的安全修正也是重新建置就會換上：改映像名稱最後的日期，`docker compose build --no-cache pocketbase`，再 `up -d`。
- 升級前先在別的資料夾跑 `tools/ci/run.sh stack`。

### 退回

換版本之前把舊映像存起來：`docker save <映像> | gzip > rollback/<名稱>.tar.gz`（`rollback/` 不進 git）。退回時 `docker load`，把 `compose.yaml` 改回去；PocketBase 的資料庫格式變了的話，要一起還原升級前的備份。

### 授權

程式是 [MIT](LICENSE)。照片、地圖資料、字型和 MapLibre 各有自己的授權，見 [THIRD_PARTY.md](THIRD_PARTY.md)。回報安全問題見 [SECURITY.md](SECURITY.md)。

---

## English

An itinerary site for travelling alone, on your own machine (a Raspberry Pi is enough). Each day's timeline, a map, the places, a to-do list and emergency numbers on one page; log in and edit the trip in the browser; anyone who is not logged in gets a copy without the hotels and flights, so the address can be shared. The interface is in Traditional Chinese and Thai.

**The trip in this repository is invented**: 2030, Bangkok and Pattaya, five days, with hotels and flights that do not exist. The sights, stations and map data are real. It only knows Thailand for now (position checks, Bangkok's rail lines, place search).

- Plain HTML, CSS and JavaScript: no framework, no build step.
- The trip lives in [PocketBase](https://pocketbase.io/) as one JSON record; nginx serves the page and forwards `/api/`.
- MapLibre GL JS with [OpenFreeMap](https://openfreemap.org/); walks and drives from [FOSSGIS's OSRM](https://routing.openstreetmap.de/); BTS, MRT and airport train routes are computed on your machine from OpenStreetMap data.
- Both containers run without root, read-only and without capabilities; the page's CSP allows no inline code or style.

### Start

Docker with Compose 2.24 or later, on Linux (arm64 or amd64).

```sh
git clone https://github.com/networkdisconnection/trip2077.git && cd trip2077
mkdir -p pb_data        # must belong to uid 1000; otherwise change user: in compose.yaml or chown it
docker compose up -d --build
docker compose exec pocketbase /pb/pocketbase trip-import /pb/seed/trip.json
```

Open `http://<the machine's LAN address>:2077` from the same network: that is what a visitor sees. Then make the accounts (never put a password in a file or a commit):

1. **superuser** (Dashboard only): `docker compose logs pocketbase | grep pbinstall`, replace `http://0.0.0.0:8090` in the printed address with `http://<LAN address>:2077`, open it, choose an email and a password. The address expires; `docker compose restart pocketbase` prints a new one.
2. **editor** (logs in on the site): Dashboard `/_/` → Collections → editors → New record.
3. On the site, press LOGIN at the bottom and use the editor's account.

**Once it holds your own trip, keep your repository private**: `seed/trip.json` says where you sleep and when nobody is home.

What to change for your own site: `seed/trip.json` (the trip; or edit in the browser and export), `pb_hooks/lib/private.js` (words only the server may know: hotel phones, short names, Thai spellings), `site/js/config.js` (Turnstile site key, public phone numbers), `compose.yaml` (port, `TURNSTILE_HOSTNAMES`), the home network in `nginx/trip2077.conf`, `pb_hooks/lib/turnstile.js` and `pb_migrations/1793923200_trip_editor.js` (`superuserIPs`; default `192.168.0.0/16`, change it before the first start), the titles in `site/index.html` and `site/manifest.webmanifest`, and your contact in `site/.well-known/security.txt` and `site/security-policy.html`.

### Editing

EDIT MODE (after logging in) changes days, timeline, places, flights, hotels and the to-do list. The page checks before it sends and PocketBase checks again with the same rules. A save from an old copy is refused instead of overwriting; the last 50 versions can be restored. Photos are re-encoded in the browser without their position, and the server refuses a photo that still has one. Passport numbers, booking references, card numbers and passwords cannot be saved.

### Public copy

Visitors get what the server has already masked, not something the page merely hides: hotels (name, address, phone, position, dates) and flights (number, airline, times) are removed or replaced by █ before the answer leaves PocketBase (`pb_hooks/lib/public.js`), and a route that starts or ends within 300 m of a hotel is not given at all. New data is private unless opened on purpose. When and where you go out during the day is still visible: if nobody should know, do not publish the address.

### Languages, offline, routes, GPS

- `?lang=th` and `?lang=zh` switch and remember the language. `npm run i18n` lists what has no Thai yet.
- Over HTTPS the page works offline after the first visit (`site/sw.js`). After any change in `site/`: `npm run build:sw`.
- OSRM is asked at most once per second and the answers are stored; `ROUTES_URL` and `SEARCH_URL` in `.env` point to servers of your own instead of FOSSGIS and Nominatim. Rail data: `npm run build:rail -- --fetch`.
- A GPS receiver on the Docker network `gps-link`, named `gps`, can answer `GET /pos` on port 8098 (Bearer `POS_TOKEN`) with `{ lat, lon, acc, tst, track }`; `tools/ci/stub.mjs` is an example. Without one the map simply shows no position.

### Export and backups

`trip-export` and then `npm run export` write the stored trip to `seed/trip.json` (the full one); `trip-import` does the opposite and keeps the old version. PocketBase makes a backup every night at 02:00 Taiwan time in `pb_data/backups/` (7 are kept); `trip-backup` makes one now. Copy them to another machine.

### Checks

Every push runs `tools/ci/run.sh`, and it runs the same way on your machine: `checks` (code, types, pages, trip data, translations, generated files, packages, secrets) and `stack` (starts the whole site on networks of its own, imports and exports the trip, asks the API as a visitor and as an editor, looks for hotels and flights in every answer, then opens the pages in Chromium, logs in, changes an address and saves). A stub stands in for the services outside.

### Security

- From outside the home network only the requests the site itself sends get through (`$trip_api_site` in `nginx/trip2077.conf`); everything else under `/api/` reads as not found, and the Dashboard exists only at home.
- A log-in from outside needs Cloudflare Turnstile: site key in `site/js/config.js`, secret as `TURNSTILE_SECRET` in `.env`, hostname in `compose.yaml`. Until it is set up nobody can log in from outside; at home it works as usual.
- Publish it through a Cloudflare Tunnel rather than an open port. nginx believes `CF-Connecting-IP` only from the tunnel's address (`10.207.77.1`, the subnet fixed in `compose.yaml`).

### Upgrading, going back

Versions are pinned and never change by themselves: tag and digest of nginx in `compose.yaml`; `PB_VERSION` with both checksums in `pocketbase/Dockerfile` and the image name in `compose.yaml`. Alpine's security fixes come with a new build as well: change the day at the end of that image name, then `docker compose build --no-cache pocketbase` and `up -d`. Run `trip-backup` first, and `tools/ci/run.sh stack` in another folder. To be able to go back, save the old image with `docker save` before; when PocketBase changed its database, the backup has to go back with it.

### Licence

The code is [MIT](LICENSE). Photos, map data, fonts and MapLibre have licences of their own: [THIRD_PARTY.md](THIRD_PARTY.md). Security reports: [SECURITY.md](SECURITY.md).
