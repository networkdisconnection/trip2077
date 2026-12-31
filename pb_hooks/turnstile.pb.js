/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// Cloudflare Turnstile on the editors' log-in from outside the home network: checked before
// PocketBase looks at the password (lib/turnstile.js; README 安全設定「Turnstile」).

onRecordAuthWithPasswordRequest((e) => {
  const lib = /** @type {typeof import('./lib/turnstile.js')} */ (require(`${__hooks}/lib/turnstile.js`));
  lib.check(e);
  e.next();
}, 'editors');
