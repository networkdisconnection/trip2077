/// <reference path="../../types/pocketbase-0.43.3.d.ts" />
// Shared by the trip hooks and console commands. PocketBase runs every handler in its own
// isolated JS context, so the handlers require() this file instead of sharing variables.

const TRIP_ID = 'trip2077dataset'; // the one record of the trip collection (site/js/api.js)
const KEEP = 50; // revisions kept

// Top-level keys in the order the page and seed/trip.json use. A body that sends `data` as a
// JSON object instead of a string arrives with its keys sorted: refuse it, the order matters.
const ORDER = ['meta', 'categories', 'flights', 'cities', 'map', 'stays', 'stayInfo', 'places', 'days', 'weather', 'intel', 'baggage', 'todo', 'emergency'];
// may follow, last: the editors' Thai of the private strings (README 語言; never in the public copy)
const LAST = 'i18n';

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** @param {unknown} v */
const kind = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

/**
 * First differences between two JSON values: changed values, and object keys in a different
 * order (the page lists some things in key order).
 * @param {unknown} a
 * @param {unknown} b
 * @param {string} path
 * @param {string[]} out
 * @returns {string[]}
 */
function diff(a, b, path, out) {
  if (out.length >= 20) return out;
  if (kind(a) !== kind(b)) {
    out.push(`${path || '/'}: ${kind(a)} != ${kind(b)}`);
  } else if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push(`${path}: length ${a.length} != ${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) diff(a[i], b[i], `${path}/${i}`, out);
  } else if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.join('\u0000') !== kb.join('\u0000')) out.push(`${path || '/'}: keys ${ka.join(',')} != ${kb.join(',')}`);
    for (const k of ka) if (Object.hasOwn(b, k)) diff(a[k], b[k], `${path}/${k}`, out);
  } else if (a !== b) {
    out.push(`${path}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
  }
  return out;
}

/**
 * Delete all but the newest KEEP revisions.
 * @param {core.App} app
 */
function trim(app) {
  const old = app.findRecordsByFilter('trip_revisions', '', '-created', 0, KEEP);
  for (const r of old) if (r) app.delete(r);
  return old.length;
}

/**
 * Keep a trip record's current data as a revision.
 * @param {core.App} app
 * @param {core.Record} rec
 * @param {string} note
 */
function keep(app, rec, note) {
  const rev = new Record(app.findCollectionByNameOrId('trip_revisions'));
  rev.set('data', rec.get('data'));
  rev.set('savedAt', rec.get('updated'));
  rev.set('note', note);
  app.save(rev);
}

/**
 * Parse trip data and check it: top-level key order, then the same JSON Schema and
 * cross-checks as the editor and npm run check (lib/trip-check.js, generated).
 * @param {string} text
 * @returns {Record<string, unknown>}
 */
function parse(text) {
  /** @type {unknown} */
  let data;
  try { data = JSON.parse(text); } catch { throw new BadRequestError('data is not valid JSON'); }
  // the public copy (lib/public.js) masks with █: it must never replace the real trip
  if (text.includes('█')) throw new BadRequestError('data is the public copy of the trip (it has █ masks) and cannot be saved');
  if (!isObj(data)) throw new BadRequestError('data must be a JSON object');
  const keys = Object.keys(data);
  const want = keys.length === ORDER.length + 1 && keys[ORDER.length] === LAST ? [...ORDER, LAST] : ORDER;
  if (keys.join(',') !== want.join(',')) throw new BadRequestError(`data must have the top-level keys ${ORDER.join(', ')} in this order, then ${LAST} if any (send it as a JSON string)`);
  const check = /** @type {{ tripErrors: (data: unknown, privatePhones: Record<string, string>) => string[] }} */ (require(`${__hooks}/lib/trip-check.js`));
  // the hotels' phone numbers are approved here, not in the site's files (lib/private.js)
  const { PRIVATE_PHONES } = /** @type {typeof import('./private.js')} */ (require(`${__hooks}/lib/private.js`));
  const errors = check.tripErrors(data, PRIVATE_PHONES);
  // one line each, under a heading line: the editor lists them as they are (site/js/edit/editor.js)
  if (errors.length) throw new BadRequestError(`行程資料沒通過伺服器的檢查（${errors.length} 項）：\n${errors.slice(0, 12).join('\n')}`);
  return data;
}

/**
 * PATCH /api/collections/trip/records/:id
 * Body: { data: "<the trip as a JSON string>", base: "<updated as read>", note?: "…" }.
 * data is sent as a string so PocketBase stores it as is (an object would be re-encoded with
 * its keys sorted). Everything runs in one transaction, so two saves cannot interleave.
 * @param {core.RecordRequestEvent} e
 */
function handleUpdate(e) {
  const rec = e.record;
  if (!rec) throw new BadRequestError('Missing record');
  const body = e.requestInfo().body || {};
  const base = typeof body.base === 'string' ? body.base : '';
  if (!base) {
    // The Dashboard's record form sends no base: trip edits go through the site's editor (or
    // `pocketbase trip-import`), which carry the version check and keep the key order.
    throw new BadRequestError(e.hasSuperuserAuth()
      ? 'Edit the trip in the site editor (EDIT MODE) or with `pocketbase trip-import`; Dashboard edits skip the version check'
      : 'Missing base (the updated value the edit started from)');
  }
  parse(rec.getString('data'));
  const note = typeof body.note === 'string' && body.note ? body.note.slice(0, 100) : '儲存前';
  e.app.runInTransaction((tx) => {
    const current = tx.findRecordById('trip', rec.id);
    const stored = current.getString('updated');
    if (stored !== base) throw new ApiError(409, 'The trip was changed elsewhere since it was loaded', {});
    keep(tx, current, note);
    e.app = tx;
    e.next();
    trim(tx);
  });
}

/**
 * Refuse anyone but an editor (or a superuser in the Dashboard).
 * @param {core.RequestEvent} e
 */
function editorsOnly(e) {
  if (e.hasSuperuserAuth()) return;
  if (!e.auth || e.auth.collection().name !== 'editors') throw new ForbiddenError('Only editors can read revisions');
}

module.exports = { TRIP_ID, KEEP, ORDER, parse, diff, trim, keep, handleUpdate, editorsOnly };
