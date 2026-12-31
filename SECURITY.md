# 安全 / Security

請用 GitHub 的私下回報：這個 repo 的 **Security → Report a vulnerability**。不要開公開的 issue，也不要在別人正在用的網站上測試；`tools/ci/run.sh stack` 可以在自己的電腦上啟動一份。

Please use GitHub's private reporting (**Security → Report a vulnerability**) instead of a public issue, and do not test on somebody's running site: `tools/ci/run.sh stack` starts one on your own machine.

## 這個 repo 裡沒有、也不能有的東西 / What must never be in here

- 真的行程：住宿、航班、日期、個人的電話和照片 / a real trip: hotels, flights, dates, private phone numbers and photos
- 密碼、token、`.env`、`pb_data/` / passwords, tokens, `.env`, `pb_data/`
- 網站實際的網域、家裡的位址 / the domain or home address of a running site

已經推上 GitHub 的秘密就當作外洩：先換掉，再處理 repo。
A secret that has reached GitHub is a leaked secret: change it first, then deal with the repository.
