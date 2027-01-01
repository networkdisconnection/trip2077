# 日常操作

English: [english.md](english.md)

## 匯出與備份

```sh
docker compose exec pocketbase /pb/pocketbase trip-export
docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":/work -w /work node:26.15.1-alpine sh -c 'npm ci --ignore-scripts && npm run export'
```

會把 PocketBase 裡的行程寫回 `seed/trip.json`（完整版，有住宿和航班）。反過來用 `trip-import`；匯入前的版本會留著。PocketBase 每天 02:00 自動備份到 `pb_data/backups/`，留 7 份；馬上備份一次：`trip-backup`。備份請另外複製到別的機器。

## 錯誤頁

404、403、429、502 等錯誤有自己的頁面（`site/errors/`，中文、泰文、英文），PocketBase 停掉時網站照樣打得開。頁面由 `tools/build-errors.mjs` 產生，改了要跑 `npm run build:errors`。

## 升級

nginx、PocketBase 和基底映像的版本都釘住，不會自己換。

- nginx：改 `compose.yaml` 的 tag 和 digest，`docker compose pull web && docker compose up -d web`。
- PocketBase：改 `pocketbase/Dockerfile` 的 `PB_VERSION` 和兩個 `PB_SHA256_…`（官方 checksums.txt 裡有）、`compose.yaml` 的映像名稱，先 `trip-backup`，再 `docker compose build pocketbase && docker compose up -d pocketbase`。Alpine 的安全修正也是重新建置就會換上：改映像名稱最後的日期，`docker compose build --no-cache pocketbase`，再 `up -d`。
- 升級前先在別的資料夾跑 `tools/ci/run.sh stack`。

## 退回

換版本之前把舊映像存起來：`docker save <映像> | gzip > rollback/<名稱>.tar.gz`（`rollback/` 不進 git）。退回時 `docker load`，把 `compose.yaml` 改回去；PocketBase 的資料庫格式變了的話，要一起還原升級前的備份。
