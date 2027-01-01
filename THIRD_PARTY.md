# 第三方元件 / Third-party components

程式是 MIT（[LICENSE](LICENSE)）。下面這些是別人的作品，各有自己的授權。
The code is MIT ([LICENSE](LICENSE)). These parts are other people's work under their own licenses.

## 放在這個 repo 裡的檔案 / Files in this repository

| 元件 / Component | 授權 / License | 檔案 / Files |
|---|---|---|
| [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) 6.19.0 | BSD-3-Clause（全文在資料夾裡 / text in the folder） | `site/vendor/maplibre-gl-6.19.0/` |
| [Rajdhani](https://github.com/itfoundry/rajdhani)、[Share Tech Mono](https://fonts.google.com/specimen/Share+Tech+Mono) | SIL Open Font License 1.1（`OFL.txt`） | `site/vendor/fonts/` |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) 的軌道路線、車站和部分地點的位置 / rail lines, stations and some positions | ODbL 1.0，© OpenStreetMap contributors | `tools/osm/rail-routes.json`、`site/data/transit.json`、`site/js/stations.js`、`pb_hooks/lib/rail-graph.js`、`seed/trip.json` 的座標 |
| [PocketBase](https://github.com/pocketbase/pocketbase) 0.43.3 的型別 / types | MIT，© 2022 - present, Gani Georgiev | `types/pocketbase-0.43.3.d.ts` |
| [Ajv](https://github.com/ajv-validator/ajv)、ajv-formats 的執行程式（打包進產生的檔案 / bundled into the generated files） | MIT | `site/vendor/trip-validate/validate.js`、`pb_hooks/lib/trip-check.js` |

### 照片 / Photos

都來自 Wikimedia Commons，縮小並裁切成網頁用的大小；兩張城市背景另外改成雙色調。改過的版本照原本的授權提供。網頁頁尾也有同樣的列表（`site/data/credits.json`），逐張的來源在 `IMAGE_RIGHTS_REGISTER.csv`。

All from Wikimedia Commons, scaled and cropped for the page; the two city backgrounds are also turned into duotones. The changed versions stay under the original license. The page's footer has the same list (`site/data/credits.json`); `IMAGE_RIGHTS_REGISTER.csv` has every source.

| 檔案 / File | 作品 / Work | 作者 / Author | 授權 / License |
|---|---|---|---|
| `site/img/palace-cc.webp` | [วัดพระศรีรัตนศาสดาราม วัดพระแก้ว กรุงเทพมหานคร - Wat Phra Kaew, Temple of Emerald Buddha, Bangkok, Thailand](https://commons.wikimedia.org/wiki/File:%E0%B8%A7%E0%B8%B1%E0%B8%94%E0%B8%9E%E0%B8%A3%E0%B8%B0%E0%B8%A8%E0%B8%A3%E0%B8%B5%E0%B8%A3%E0%B8%B1%E0%B8%95%E0%B8%99%E0%B8%A8%E0%B8%B2%E0%B8%AA%E0%B8%94%E0%B8%B2%E0%B8%A3%E0%B8%B2%E0%B8%A1_%E0%B8%A7%E0%B8%B1%E0%B8%94%E0%B8%9E%E0%B8%A3%E0%B8%B0%E0%B9%81%E0%B8%81%E0%B9%89%E0%B8%A7_%E0%B8%81%E0%B8%A3%E0%B8%B8%E0%B8%87%E0%B9%80%E0%B8%97%E0%B8%9E%E0%B8%A1%E0%B8%AB%E0%B8%B2%E0%B8%99%E0%B8%84%E0%B8%A3_-_Wat_Phra_Kaew,_Temple_of_Emerald_Buddha,_Bangkok,_Thailand.jpg) | Basile Morin | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `site/img/pho-cc.webp` | [Wat Pho, Bangkok, Tailandia, 2013-08-22, DD 07](https://commons.wikimedia.org/wiki/File:Wat_Pho,_Bangkok,_Tailandia,_2013-08-22,_DD_07.jpg) | Diego Delso | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| `site/img/mahanakhon-cc.webp` | [Maha Nakhon tower Bangkok](https://commons.wikimedia.org/wiki/File:Maha_Nakhon_tower_Bangkok.jpg) | Ninaras | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `site/img/truth-cc.webp` | [Sanctuary of Truth 2016-02-19-02](https://commons.wikimedia.org/wiki/File:Sanctuary_of_Truth_2016-02-19-02.jpg) | Rolf Heinrich, Köln | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| `site/img/bkk-cc.webp` | [Suvarnabhumi International Airport, Bangkok, Thailand](https://commons.wikimedia.org/wiki/File:Suvarnabhumi_International_Airport,_Bangkok,_Thailand.jpg) | Vyacheslav Argenberg | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `site/img/bg-bangkok-cc.webp` | [Bangkok, Thailand, Benjakitti Park, 2024](https://commons.wikimedia.org/wiki/File:Bangkok,_Thailand,_Benjakitti_Park,_2024.jpg) | OPK-Photography | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `site/img/bg-pattaya-cc.webp` | [Pattaya Bay, Vista, Thailand](https://commons.wikimedia.org/wiki/File:Pattaya_Bay,_Vista,_Thailand.jpg) | Vyacheslav Argenberg | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `site/img/tpe-cc.webp` | [2015-11-15 Sunrise at Taiwan Taoyuan International Airport Terminal 1](https://commons.wikimedia.org/wiki/File:2015-11-15_Sunrise_at_Taiwan_Taoyuan_International_Airport_Terminal_1.jpg) | Cheng-en Cheng | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) |
| `site/img/arun-cc.webp` | [Wat Arun in 2023](https://commons.wikimedia.org/wiki/File:Wat_Arun_in_2023.jpg) | Radek Kucharski | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |

## 架設時才下載的 / Downloaded when it is set up

| 元件 / Component | 授權 / License |
|---|---|
| nginx（`nginx/nginx-unprivileged`） | BSD-2-Clause |
| PocketBase（官方執行檔 / official binary） | MIT |
| Alpine Linux | 各套件自己的授權 / per package |

## 執行時會連的服務 / Services used while it runs

| 服務 / Service | 做什麼 / For | 說明 / Notes |
|---|---|---|
| [OpenFreeMap](https://openfreemap.org/) | 地圖圖磚 / map tiles | 訪客的瀏覽器直接連 / asked by the visitor's browser |
| [FOSSGIS OSRM](https://routing.openstreetmap.de/about.html) | 走路、開車的路線 / walks and drives | 伺服器問，每秒最多一次 / asked by the server, at most once a second |
| [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) | 地點搜尋 / place search | 只在按「搜尋」時 / only when 搜尋 is pressed |
| Cloudflare Turnstile | 從外面登入 / log-in from outside | 打開登入視窗時才載入 / loaded when the dialog opens |

## 搭配使用、但不包含在這裡的 / Used with it, not included

- [cloudflared](https://github.com/cloudflare/cloudflared)（Apache-2.0）：用 Cloudflare Tunnel 公開網站時 / to publish the site through a Cloudflare Tunnel
- GPS 接收端：另一個程式，自己準備 / a GPS receiver is a program of your own
