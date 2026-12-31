/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// Phase 3 C: precomputed routes, one record per leg (README 路線). pb_hooks/lib/routes.js
// fills them every 5 minutes; the page reads them (public, like the trip itself). key: hash of
// the mode and the leg's end points (site/js/legs.js); data: { parts } (types.js RoutePart).
// The bookkeeping fields are hidden: only superusers (and the hooks) see them.

migrate((app) => {
  const routes = new Collection({ type: 'base', name: 'routes' });
  routes.listRule = '';
  routes.viewRule = '';
  routes.fields.add(
    new TextField({ name: 'key', required: true, min: 16, max: 16, pattern: '^[0-9a-f]{16}$' }),
    new SelectField({ name: 'profile', required: true, maxSelect: 1, values: ['foot', 'car', 'rail'] }),
    new TextField({ name: 'spec', required: true, max: 300, hidden: true }), // what was routed, as text (its hash is the key)
    new SelectField({ name: 'status', required: true, maxSelect: 1, values: ['ok', 'none', 'error'] }),
    new JSONField({ name: 'data', maxSize: 2097152 }),
    new NumberField({ name: 'dist', hidden: true }), // metres
    new NumberField({ name: 'secs', hidden: true }), // foot / car: OSRM's time; rail: the walks only
    new NumberField({ name: 'tries', onlyInt: true, hidden: true }),
    new DateField({ name: 'next', hidden: true }), // none / error: when to try again
    new TextField({ name: 'err', max: 300, hidden: true }),
    new BoolField({ name: 'stale', hidden: true }), // trip-routes rebuild: compute again
    new DateField({ name: 'used', hidden: true }), // last time a leg or the planner needed it (unused ones are pruned)
    new AutodateField({ name: 'created', onCreate: true, onUpdate: false }),
    new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }));
  unmarshal({ indexes: ['CREATE UNIQUE INDEX idx_routes_key ON routes (key)'] }, routes);
  app.save(routes);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId('routes')); } catch { /* already gone */ }
});
