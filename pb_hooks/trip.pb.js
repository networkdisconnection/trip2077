/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// Saving the trip: conflict check, revision, server-side checks, then the save itself
// (lib/trip.js). Each handler runs in its own JS context, hence the require() inside.

onRecordUpdateRequest((e) => {
  const lib = /** @type {typeof import('./lib/trip.js')} */ (require(`${__hooks}/lib/trip.js`));
  lib.handleUpdate(e);
}, 'trip');

// Revisions are for editors only. The list rule alone would answer guests with an empty
// list; refuse outright instead.
onRecordsListRequest((e) => {
  const lib = /** @type {typeof import('./lib/trip.js')} */ (require(`${__hooks}/lib/trip.js`));
  lib.editorsOnly(e);
  e.next();
}, 'trip_revisions');

onRecordViewRequest((e) => {
  const lib = /** @type {typeof import('./lib/trip.js')} */ (require(`${__hooks}/lib/trip.js`));
  lib.editorsOnly(e);
  e.next();
}, 'trip_revisions');

// The public copy (lib/public.js, README 公開版): a visitor who is not logged in gets the trip
// without hotel names, addresses, positions or check-in details, and without flight numbers,
// airlines or flight times. This runs for every way a record leaves PocketBase (view, list,
// realtime), so the API itself never carries the hidden values; the stored record is untouched.
onRecordEnrich((e) => {
  const rec = e.record;
  if (rec && !e.requestInfo?.auth) {
    const pub = /** @type {typeof import('./lib/public.js')} */ (require(`${__hooks}/lib/public.js`));
    const legs = /** @type {{ tripLegs: (t: import('./lib/public.js').Trip) => import('./lib/public.js').PlacedLeg[] }} */ (require(`${__hooks}/lib/legs.js`));
    rec.set('data', JSON.stringify(pub.publicTrip(JSON.parse(rec.getString('data')), legs.tripLegs)));
  }
  e.next();
}, 'trip');
