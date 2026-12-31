/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// Photos are public, so none may say where it was taken (lib/photo.js). The editor's uploads
// are re-encoded in the browser and carry no metadata; this refuses anything that still has a
// GPS position, however it was uploaded (the Dashboard included).

onRecordCreateRequest((e) => {
  const lib = /** @type {typeof import('./lib/photo.js')} */ (require(`${__hooks}/lib/photo.js`));
  lib.refuseGps(e);
  e.next();
}, 'photos');

onRecordUpdateRequest((e) => {
  const lib = /** @type {typeof import('./lib/photo.js')} */ (require(`${__hooks}/lib/photo.js`));
  lib.refuseGps(e);
  e.next();
}, 'photos');
