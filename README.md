# trip2077

[![CI](https://github.com/networkdisconnection/trip2077/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/networkdisconnection/trip2077/actions/workflows/ci.yml)

**一個人旅行用的行程網站，放在自己的機器上（Raspberry Pi 也可以）。時間軸、地圖、地點資料和待辦都在同一頁，登入後直接在網頁上改。**

*An itinerary site for travelling alone, on your own machine (a Raspberry Pi is enough): timeline, map, places and to-do list on one page, edited in the browser.*

## 可以做什麼 / Features

- **一頁看完整個行程**：每天的時間軸、地圖、地點資料、出發前待辦和緊急電話。沒有網路也打得開。
- **登入後直接在網頁上改。** 每次存檔前的版本都留著，可以還原。
- **可以把網址傳給家人看。** 沒登入的人看到的是遮掉住宿和航班的版本，而且在伺服器送出之前就遮好了。
- **算好路線**：走路、開車、BTS、MRT 和機場快線，每一段要多久都先算好。
- **繁體中文和泰文**，右上角切換。
- 選用：接上 GPS 接收端，登入後在地圖上看到手機目前的位置和今天的軌跡。

**這個 repo 裡的行程是虛構的**：2030 年、曼谷和芭達雅、五天四夜，飯店和航班都不存在。景點、車站和地圖資料是真的。目前只支援泰國（座標檢查、曼谷的捷運路線、地點搜尋都限定泰國）。

## 架構 / Architecture

```mermaid
flowchart LR
  browser["瀏覽器<br/>訪客、編輯者"]
  subgraph HOST["你的機器（Docker）"]
    web["nginx :2077<br/>網頁、錯誤頁"]
    pb["PocketBase<br/>行程、照片、帳號<br/>遮好公開版"]
  end
  tiles["OpenFreeMap<br/>地圖"]
  osrm["FOSSGIS OSRM<br/>走路、開車的路線"]
  search["Nominatim<br/>地點搜尋"]
  gps["GPS 接收端（選用）"]
  browser -- "區網，或 Cloudflare Tunnel" --> web
  web -- "/api/" --> pb
  browser --> tiles
  pb --> osrm
  pb --> search
  pb --> gps
```

- 網站是純 HTML、CSS 和 JavaScript，沒有框架，也不用建置。只用到幾個 API，所以直接用 `fetch`，沒有用 PocketBase 的 SDK。
- 行程存在 [PocketBase](https://pocketbase.io/)（整份行程一筆 JSON），nginx 提供網頁、把 `/api/` 轉給它。
- 地圖是 MapLibre GL JS 加 [OpenFreeMap](https://openfreemap.org/)；走路和開車的路線問 [FOSSGIS 的 OSRM](https://routing.openstreetmap.de/)，BTS、MRT 和機場快線用 OpenStreetMap 的資料在自己的機器上算。
- 兩個容器都不是 root、檔案系統唯讀、拿掉所有特權；網頁的 CSP 不允許行內程式和樣式。

## 需要準備 / Requirements

- 一台 Linux 主機（arm64 或 amd64），裝好 Docker 和 Compose 2.24 以上
- 選用：一個放在 Cloudflare 上的網域，要從外面打開網站時用（Tunnel 和 Turnstile 都有免費方案）
- 選用：一個 GPS 接收端（[docs/usage.md](docs/usage.md#gps)）

## 開始 / Quick start

```sh
git clone https://github.com/networkdisconnection/trip2077.git && cd trip2077
mkdir -p pb_data        # 要屬於 uid 1000；不是的話改 compose.yaml 的 user:，或 sudo chown 1000:1000 pb_data
docker compose up -d --build
docker compose exec pocketbase /pb/pocketbase trip-import /pb/seed/trip.json
```

用同一個區網的電腦或手機打開 `http://<主機的區網 IP>:2077`，就會看到訪客的版本。接著照 **[docs/setup.md](docs/setup.md)** 建立帳號、換成自己的行程。

**改成自己的行程以後，請把你的 repo 設成私有。** `seed/trip.json` 會有你住哪裡、什麼時候不在家。

## 文件 / Documentation

| 文件 / Document | 內容 / Contents |
|---|---|
| [docs/setup.md](docs/setup.md) | 啟動、建立帳號、換成自己的行程、安全設定 |
| [docs/usage.md](docs/usage.md) | 網頁編輯、公開版、語言、離線、路線、GPS |
| [docs/operations.md](docs/operations.md) | 匯出與備份、錯誤頁、升級、退回 |
| [docs/ci.md](docs/ci.md) | 檢查：每一項在測什麼、怎麼只跑一項 |
| [docs/english.md](docs/english.md) | The manual in English |

程式的註解寫「README 安全設定」「README 公開版」的時候，指的是這些文件裡同名的段落。

## 裡面有什麼 / What is inside

| 位置 / Path | 內容 / Contents |
|---|---|
| `compose.yaml`、`nginx/`、`pocketbase/` | 兩個容器和它們的設定 |
| `site/` | 網頁：`js/`、`css/`、錯誤頁、地圖程式和字型（`vendor/`） |
| `pb_hooks/`、`pb_migrations/` | PocketBase 裡跑的程式：公開版、路線、搜尋、登入驗證；資料表 |
| `schema/` | 行程的格式，網頁和伺服器都用它檢查 |
| `seed/trip.json` | 示範行程 |
| `tools/` | 檢查、產生檔案、匯入匯出、CI |
| `types/` | 型別檢查用的定義 |
| `docs/` | 文件 |

## 檢查 / Checks

每次推送，GitHub 都會跑 `tools/ci/run.sh`。在自己的電腦上跑的是同一支：

```sh
tools/ci/run.sh checks   # 程式、型別、網頁、行程資料、翻譯、產生的檔案、套件、有沒有秘密
tools/ci/run.sh stack    # 真的把網站啟動起來測（獨立的網路和名稱，不影響正在用的網站）
```

每一項在測什麼，看 [docs/ci.md](docs/ci.md)。

## English summary

- **One page for the whole trip:** each day's timeline, a map, the places, a to-do list and emergency numbers. It works offline after the first visit. The interface is in Traditional Chinese and Thai.
- **Edit in the browser** after logging in; the last 50 versions can be restored.
- **Share the address:** anyone who is not logged in gets a copy without the hotels and flights, masked on the server before it is sent.
- **Two containers:** nginx and PocketBase, without root, read-only and without capabilities. Plain HTML, CSS and JavaScript, no build step.
- **The trip in this repository is invented** (2030, Bangkok and Pattaya); the sights, stations and map data are real. It only knows Thailand for now.
- Setup, use, backups, checks and upgrades in English: [docs/english.md](docs/english.md).

## 安全 / Security

> [!WARNING]
> **換成自己的行程以後，請把你的 repo 設成私有，也不要把 `.env` 放進 git。** 行程裡有你住哪裡、什麼時候不在家。
>
> **Once it holds your own trip, keep your repository private, and never commit `.env`.** The trip says where you sleep and when nobody is home.

發現安全問題，請照 [SECURITY.md](SECURITY.md) 私下回報。
To report a vulnerability, see [SECURITY.md](SECURITY.md).

## 授權 / License

程式是 [MIT](LICENSE)。照片、地圖資料、字型和 MapLibre 各有自己的授權，見 [THIRD_PARTY.md](THIRD_PARTY.md)。
The code is [MIT](LICENSE). Photos, map data, fonts and MapLibre have licenses of their own: [THIRD_PARTY.md](THIRD_PARTY.md).
