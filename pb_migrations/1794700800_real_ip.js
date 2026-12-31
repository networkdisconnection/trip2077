/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// The visitor's address PocketBase uses (its rate limits, logs and superuser IP list): the
// X-Real-IP header and nothing else. nginx always sets it (nginx/pocketbase-proxy.inc): the
// connection's own address, or for the Cloudflare tunnel the visitor's CF-Connecting-IP (never a
// private one, nginx/trip2077.conf $trip_client_ip). PocketBase is reachable only from nginx, so
// the header cannot come from anyone else. The first migration set the same; this one records why
// (it runs once: npm run audit:public checks the live setting every time).

migrate((app) => {
  const s = app.settings();
  s.trustedProxy.headers = ['X-Real-IP'];
  s.trustedProxy.useLeftmostIP = false;
  app.save(s);
}, () => {
  // nothing to undo: the earlier migration's values are the same
});
