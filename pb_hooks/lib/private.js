/// <reference path="../../types/pocketbase-0.43.3.d.ts" />
// What the code has to know about this trip and no visitor may read: numbers and names that say
// where the traveller sleeps and how they fly. pb_hooks is never served; only PocketBase (lib/trip.js
// on every save, lib/public.js for the public copy) and the tools read this file. The names the trip
// data itself spells out are not repeated here (lib/public.js secretWords reads them from the trip).
// Everything below belongs to the example trip and is invented: put your own trip's values here, and
// keep a repository with real ones private.

/**
 * The hotels' phone numbers that may be in the trip data: verified public business numbers, like
 * PUBLIC_PHONES in site/js/config.js, but kept here because a hotel's number says where the
 * traveller sleeps. The editor in the browser leaves the hotels' numbers to PocketBase.
 * @type {Record<string, string>} number: where it is published
 */
const PRIVATE_PHONES = {
  '+66 2 555 0100': 'Demoria Garden Hotel (invented)',
};

/**
 * Other names the text may use for the hotels and the airline (short names).
 * @type {string[]}
 */
const ALIASES = ['範航'];

/**
 * Thai spellings of the same names: never in a translation the site serves (npm run i18n).
 * @type {string[]}
 */
const THAI_NAMES = ['เดโมเรีย', 'แซมเพลีย', 'เอ็กแซมเปิลแอร์เวย์ส'];

module.exports = { PRIVATE_PHONES, ALIASES, THAI_NAMES };
