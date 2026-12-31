// What must not be in anything a visitor can read, worked out from the full trip: the names of the
// hotels, the flights and the airlines (pb_hooks/lib/public.js secretWords, plus any two or more
// words in a row of a hotel's name, and the Thai spellings in pb_hooks/lib/private.js), and the
// times of day only the full trip has: a flight time in a code comment gives the flight away as
// much as its number (2026-12-31: three comments in site/js had one).
import { pbLib } from './pb-lib.mjs';
import { tripLegs } from '../site/js/legs.js';

// a time of day by itself, not part of 15:39:48 (when a record was saved)
const TIME = /(?<![\d:])(?:[01]?\d|2[0-3]):[0-5]\d(?!\d|:\d)/g;

/**
 * Every string in a value (keys too).
 * @param {unknown} v
 * @param {string[]} [out]
 * @returns {string[]}
 */
export function strings(v, out = []) {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (typeof v === 'object' && v !== null) for (const [k, x] of Object.entries(v)) { out.push(k); strings(x, out); }
  return out;
}

/**
 * Two or more words in a row of a name ("Riverside Garden Hotel & Spa": "Garden Hotel", "Hotel & Spa", …).
 * @param {string} name
 */
function runs(name) {
  const words = name.split(/\s+/).filter(Boolean);
  /** @type {string[]} */
  const out = [];
  for (let i = 0; i < words.length; i += 1) {
    for (let j = i + 1; j < words.length; j += 1) {
      const part = words.slice(i, j + 1);
      if (part.filter((w) => /[\p{L}\d]/u.test(w)).length >= 2 && [part[0], part[part.length - 1]].every((w) => /[\p{L}\d]/u.test(w))) out.push(part.join(' ').replace(/[,.]+$/, ''));
    }
  }
  return out;
}

/**
 * @param {string} root  the repository
 * @param {any} full  the full trip (seed/trip.json)
 * @param {any} [copy]  its public copy, when the caller has it already
 * @returns {{ names: string[], times: string[], all: string[] }}  names in lower case
 */
export function privateWords(root, full, copy) {
  const pub = pbLib(root, 'public');
  const { THAI_NAMES } = pbLib(root, 'private');
  const seen = strings(copy ?? pub.publicTrip(full, tripLegs));
  const shown = seen.join('\n').toLowerCase();
  const hotel = full.stays.flatMap((/** @type {string} */ id) => runs(full.places[id]?.name ?? ''));
  const names = [...new Set([...pub.secretWords(full), ...hotel, ...THAI_NAMES].map((w) => String(w).toLowerCase()))]
    .filter((w) => !shown.includes(w));
  const open = new Set(shown.match(TIME) ?? []);
  const times = [...new Set(strings({ ...full, i18n: null }).flatMap((s) => s.match(TIME) ?? []))].filter((t) => !open.has(t)).sort();
  return { names, times, all: [...names, ...times] };
}

/**
 * The private words a text has (a time only as a time of its own, not inside a longer number).
 * @param {string} text
 * @param {{ names: string[], times: string[] }} words
 * @returns {string[]}
 */
export function findPrivate(text, words) {
  const low = text.toLowerCase();
  const at = new Set(text.match(TIME) ?? []);
  return [...words.names.filter((w) => low.includes(w)), ...words.times.filter((t) => at.has(t))];
}

/** A private word as a check may print it: its first two characters and its length. @param {string} w */
export const hint = (w) => (/^\d/.test(w) && w.includes(':') ? 'a time of day only the full trip has' : `${w.slice(0, 2)}… (${w.length} characters)`);
