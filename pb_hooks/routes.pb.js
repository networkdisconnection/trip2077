/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// Routes of the trip's legs (README 路線, lib/routes.js): every 5 minutes the legs that
// have no route yet are computed and stored, and routes no leg uses any more are deleted; the
// page reads the current legs' routes from /api/trip/legs (visitors: only the legs away from
// the hotels); editors get the planner at /api/trip/route: GET between two places of the trip
// (stored like the legs), POST when an end is a place found by search or where the phone is
// (computed, never stored). Since 2026-12-10 the planner works from the public URL too (log-in
// behind Cloudflare Turnstile); nginx lets it through like the other requests the site sends.
// The routes collection itself is for editors only.

cronAdd('trip2077-routes', '*/5 * * * *', () => {
  const lib = /** @type {typeof import('./lib/routes.js')} */ (require(`${__hooks}/lib/routes.js`));
  lib.run();
});

routerAdd('GET', '/api/trip/route', (e) => {
  const lib = /** @type {typeof import('./lib/routes.js')} */ (require(`${__hooks}/lib/routes.js`));
  return lib.plan(e);
}, $apis.requireAuth('editors'));

routerAdd('POST', '/api/trip/route', (e) => {
  const lib = /** @type {typeof import('./lib/routes.js')} */ (require(`${__hooks}/lib/routes.js`));
  return lib.planAt(e);
}, $apis.requireAuth('editors'));

// Public on purpose: legRoutes() picks what a visitor may see (lib/public.js publicLegKeys).
routerAdd('GET', '/api/trip/legs', (e) => {
  const lib = /** @type {typeof import('./lib/routes.js')} */ (require(`${__hooks}/lib/routes.js`));
  return lib.legRoutes(e);
});
