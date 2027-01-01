# 安全 / Security

## 回報安全問題 / Reporting a vulnerability

請用 GitHub 的私下回報：這個 repo 的 **Security → Report a vulnerability**。不要開公開的 issue，也不要在別人正在用的網站上測試；`tools/ci/run.sh stack` 可以在自己的電腦上啟動一份。

Please use GitHub's private vulnerability reporting (**Security → Report a vulnerability**). Do not open a public issue, and do not test on somebody's running site: `tools/ci/run.sh stack` starts one on your own machine.

## 支援的版本 / Supported versions

只有 `main` 最新的內容會修正。
Only the latest state of `main` gets fixes.

## 這裡沒有、也不能有的東西 / What must never be in here

- 真的行程：住宿、航班、日期、個人的電話和照片 / a real trip: hotels, flights, dates, private phone numbers and photos
- 密碼、token、`.env`、`pb_data/` / passwords, tokens, `.env`, `pb_data/`
- 網站實際的網域、家裡的位址 / the domain or home address of a running site

真實的值只放在那台主機的 `.env`（權限 600）和 `pb_data/`，兩個都寫在 `.gitignore`。

The real values live only on the machine itself, in `.env` (mode 600) and `pb_data/`.

## 推上去之前 / Before you push

```sh
tools/ci/run.sh checks   # 最後一項用 gitleaks 找密碼和金鑰 / the last step looks for keys with gitleaks
```

再看一遍 `git diff --cached`：行程、照片和設定檔裡，沒有上面列的東西。
Then look through `git diff --cached` for anything on the list above.

## 秘密不小心推上去了 / If a secret was pushed

只要上過 GitHub，就當作已經外洩：

1. 馬上停下來，不要再推。
2. 換掉那個秘密：密碼和 token 重設，`.env` 換成新的值。
3. 再處理 repo：刪掉重建。不要只靠改寫 git 歷史補救：複本、快取和 fork 都可能還留著。

A secret that has reached GitHub is a leaked secret: stop, change it first, then delete and recreate the repository. Rewriting the history is not enough.
