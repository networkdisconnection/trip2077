/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// trip2077 web editor: collections, access rules and app settings. Everything PocketBase
// needs is defined here (Dashboard edits do not write migrations: --automigrate=false).

migrate((app) => {
  const EDITORS = '@request.auth.collectionName = "editors"';

  // PocketBase creates a "users" auth collection that anyone may sign up to. This site has no
  // public accounts (editors are created by hand; friends will get their own collection
  // later), so remove it instead of leaving an open sign-up endpoint.
  try {
    const users = app.findCollectionByNameOrId('users');
    app.delete(users);
  } catch { /* already removed */ }
  const created = () => new AutodateField({ name: 'created', onCreate: true, onUpdate: false });
  const updated = () => new AutodateField({ name: 'updated', onCreate: true, onUpdate: true });

  // editors: accounts that may change the trip. Created by hand in the Dashboard; no sign-up.
  // Every rule stays null: only superusers can list, view, add or change editor accounts.
  const editors = new Collection({ type: 'auth', name: 'editors' });
  editors.fields.add(created(), updated());
  editors.authToken.duration = 604800; // 7 days, then log in again
  editors.passwordAuth.enabled = true;
  editors.passwordAuth.identityFields = ['email'];
  editors.authAlert.enabled = false; // no mail server
  app.save(editors);
  // the password field exists once the auth collection is saved
  const saved = app.findCollectionByNameOrId('editors');
  const pw = /** @type {core.PasswordField} */ (saved.fields.getByName('password'));
  pw.min = 16;
  app.save(saved);

  // trip: one record holding the whole itinerary (same shape as seed/trip.json).
  // Created by `pocketbase trip-import`; editors may only update it.
  const trip = new Collection({ type: 'base', name: 'trip' });
  trip.listRule = '';
  trip.viewRule = '';
  trip.updateRule = EDITORS;
  trip.fields.add(new JSONField({ name: 'data', required: true, maxSize: 1048576 }), created(), updated()); // trip.json is about 55 KB
  app.save(trip);

  // photos: pictures uploaded from the editor. Anyone can view a photo; only editors can
  // list, add or remove them.
  const photos = new Collection({ type: 'base', name: 'photos' });
  photos.listRule = EDITORS;
  photos.viewRule = '';
  photos.createRule = EDITORS;
  photos.updateRule = EDITORS;
  photos.deleteRule = EDITORS;
  photos.fields.add(new FileField({ name: 'file', required: true, maxSelect: 1, maxSize: 5242880, mimeTypes: ['image/jpeg', 'image/png', 'image/webp'], protected: false }), created(), updated());
  app.save(photos);

  // trip_revisions: the data as it was before each save. Written only by pb_hooks (create,
  // update and delete stay null); editors may read it (pb_hooks also refuse guests outright).
  const revs = new Collection({ type: 'base', name: 'trip_revisions' });
  revs.listRule = EDITORS;
  revs.viewRule = EDITORS;
  revs.fields.add(
    new JSONField({ name: 'data', required: true, maxSize: 1048576 }),
    new DateField({ name: 'savedAt' }), // when this version had been saved
    new TextField({ name: 'note', max: 100 }),
    created());
  unmarshal({ indexes: ['CREATE INDEX idx_trip_revisions_created ON trip_revisions (created)'] }, revs);
  app.save(revs);

  const s = app.settings();
  s.meta.appName = 'trip2077';
  s.meta.appURL = 'http://192.168.1.10:2077';
  // nginx is the only client; it passes the visitor's address in X-Real-IP
  s.trustedProxy.headers = ['X-Real-IP'];
  s.trustedProxy.useLeftmostIP = false;
  // superuser access (Dashboard and API) only from the home network
  s.superuserIPs = ['192.168.0.0/16'];
  unmarshal({
    rateLimits: {
      enabled: true,
      rules: [
        { label: '*:auth', audience: '', duration: 60, maxRequests: 5 }, // log-ins: 5 per minute
        { label: '*:create', audience: '', duration: 5, maxRequests: 20 },
        { label: '/api/batch', audience: '', duration: 1, maxRequests: 3 },
        { label: '/api/', audience: '', duration: 10, maxRequests: 300 },
      ],
    },
  }, s);
  s.batch.enabled = false;
  // daily backup at 18:00 UTC = 02:00 in Taiwan, keep 7 (pb_data/backups)
  s.backups.cron = '0 18 * * *';
  s.backups.cronMaxKeep = 7;
  app.save(s);
}, (app) => {
  for (const name of ['trip_revisions', 'photos', 'trip', 'editors']) {
    try { app.delete(app.findCollectionByNameOrId(name)); } catch { /* already gone */ }
  }
  const s = app.settings();
  s.trustedProxy.headers = [];
  s.superuserIPs = [];
  s.rateLimits.enabled = false;
  s.backups.cron = '';
  app.save(s);
});
