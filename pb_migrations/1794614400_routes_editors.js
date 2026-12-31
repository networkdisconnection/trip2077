/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// The routes collection is for editors only (11/14, README 公開版). The page reads the routes of
// the trip's current legs from /api/trip/legs (pb_hooks/lib/routes.js legRoutes), which gives
// visitors only the legs away from the hotels; the records themselves (old legs, the planner's
// results, moves to and from the hotels) never reach a visitor.

migrate((app) => {
  const routes = app.findCollectionByNameOrId('routes');
  routes.listRule = '@request.auth.collectionName = "editors"';
  routes.viewRule = '@request.auth.collectionName = "editors"';
  app.save(routes);
}, (app) => {
  const routes = app.findCollectionByNameOrId('routes');
  routes.listRule = '';
  routes.viewRule = '';
  app.save(routes);
});
