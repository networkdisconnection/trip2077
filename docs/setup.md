# 架設

English: [english.md](english.md)

## 啟動

需要 Docker 和 Compose（2.24 以上）、一個 Linux 主機（arm64 或 amd64）。

```sh
git clone https://github.com/networkdisconnection/trip2077.git && cd trip2077
mkdir -p pb_data        # 要屬於 uid 1000；不是的話改 compose.yaml 的 user:，或 sudo chown 1000:1000 pb_data
docker compose up -d --build
docker compose exec pocketbase /pb/pocketbase trip-import /pb/seed/trip.json
```

用同一個區網的電腦或手機打開 `http://<主機的區網 IP>:2077`，就會看到訪客的版本。

## 建立帳號

密碼不要寫進檔案或 commit。

1. **superuser**（只用在後台）：執行 `docker compose logs pocketbase | grep pbinstall`，把印出來的網址裡的 `http://0.0.0.0:8090` 換成 `http://<主機的區網 IP>:2077`，用瀏覽器打開，設定 email 和密碼。網址有時效，過期就 `docker compose restart pocketbase` 再拿一次。
2. **editor**（用來登入網站）：後台 `/_/` → Collections → editors → New record。
3. 回到網站，按頁尾的 LOGIN，用 editor 的帳號登入。

## 換成自己的行程

**改成自己的行程以後，請把你的 repo 設成私有。** `seed/trip.json` 會有你住哪裡、什麼時候不在家。

要換成自己的地方：

| 檔案 | 內容 |
|---|---|
| `seed/trip.json` | 行程。可以在網頁上改好再匯出（見 [匯出與備份](operations.md#匯出與備份)） |
| `pb_hooks/lib/private.js` | 只有伺服器知道的字：住宿的電話、飯店和航空公司的簡稱、飯店名的泰文拼法 |
| `site/js/config.js` | Turnstile 的 site key、可以公開的商家電話 |
| `compose.yaml` | 對外的 port、`TURNSTILE_HOSTNAMES`（你的網域） |
| `nginx/trip2077.conf`、`pb_hooks/lib/turnstile.js`、`pb_migrations/1793923200_trip_editor.js`（`superuserIPs`） | 家裡的網段。預設 `192.168.0.0/16` 都算家裡；用 `10.` 開頭的網路，要在第一次啟動之前改好這三個地方 |
| `site/index.html`、`site/manifest.webmanifest`、`site/og.png` | 標題、連結預覽 |
| `site/.well-known/security.txt`、`site/security-policy.html` | 你的聯絡信箱和網域 |

## 安全設定

- 家裡以外的人只能送網站自己會送的請求（`nginx/trip2077.conf` 的 `$trip_api_site`），其他 `/api/` 一律回「不存在」；後台 `/_/` 和 superuser 只在家裡的網路能用。
- 從外面登入要先通過 Cloudflare Turnstile：在 Cloudflare 後台建一個 widget，site key 放 `site/js/config.js`，secret 放 `.env` 的 `TURNSTILE_SECRET`，網域放 `compose.yaml` 的 `TURNSTILE_HOSTNAMES`。Turnstile 沒設好就不能從外面登入，在家裡照常。
- 公開網址建議用 Cloudflare Tunnel，不要在路由器開 port。nginx 只相信從通道位址（`10.207.77.1`，`compose.yaml` 固定的網段）來的 `CF-Connecting-IP`；改了網段，`nginx/trip2077.conf` 要一起改。
- `.env` 不進 git，用 `read -rsp` 輸入，不要貼在指令裡：`read -rsp 'secret: ' S && printf 'TURNSTILE_SECRET=%s\n' "$S" >> .env && unset S && chmod 600 .env`，再 `docker compose up -d`。
