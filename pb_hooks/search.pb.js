/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// POST /api/trip/search: places by name for the map's route planner, editors only. PocketBase
// asks OpenStreetMap's Nominatim (lib/search.js); the words travel in the body, so no URL or
// log has them, and the browser never talks to Nominatim itself (CSP unchanged).
routerAdd('POST', '/api/trip/search', (e) => {
  const lib = /** @type {typeof import('./lib/search.js')} */ (require(`${__hooks}/lib/search.js`));
  return lib.search(e);
}, $apis.requireAuth('editors'));
