# CI

English: [english.md](english.md#checks)

## 檢查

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
