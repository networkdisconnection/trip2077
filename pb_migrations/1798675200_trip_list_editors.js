/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// The trip as a list is for editors only (12/31, README 公開版). The page reads the one record by its
// id, where visitors get the masked copy. A list takes a filter, and a filter looks at the stored
// record, not at the masked copy: by asking again and again, a visitor could have guessed the hidden
// text letter by letter. From outside nginx never let that request through; now PocketBase refuses it too.

migrate((app) => {
  const trip = app.findCollectionByNameOrId('trip');
  trip.listRule = '@request.auth.collectionName = "editors"';
  app.save(trip);
}, (app) => {
  const trip = app.findCollectionByNameOrId('trip');
  trip.listRule = '';
  app.save(trip);
});
