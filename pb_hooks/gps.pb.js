/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// GET /api/trip/gps: the current position and today's track for the map, editors only (from
// the public URL too since 2026-12-10: the log-in is behind Cloudflare Turnstile there; nginx
// lets it through like the other requests the site sends). PocketBase asks the GPS receiver
// itself (lib/gps.js); the browser never talks to the receiver.
routerAdd('GET', '/api/trip/gps', (e) => {
  const lib = /** @type {typeof import('./lib/gps.js')} */ (require(`${__hooks}/lib/gps.js`));
  lib.handle(e);
}, $apis.requireAuth('editors'));
