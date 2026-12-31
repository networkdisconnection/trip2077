// Small pure helpers shared by the page modules.

/** @param {number|string} n */
export const pad2 = (n) => String(n).padStart(2, '0');

/** @param {number} n */
export const fmt = (n) => Number(n).toLocaleString('en-US');

/**
 * Google Maps search link for a place.
 * @param {string} q
 */
export const gmaps = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

/**
 * Whether the page was opened on the home network (a LAN address, localhost) rather than through
 * the public URL: the Dashboard works only there (nginx), and the log-in needs no Turnstile.
 * @param {string} [host]
 */
export const lanHost = (host = location.hostname) => host === '' || host === 'localhost' || host === '[::1]'
  || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);

/**
 * First element for every distinct key, in order.
 * @template T
 * @param {T[]} list
 * @param {(x: T) => string} key
 * @returns {T[]}
 */
export function uniqueBy(list, key) {
  const seen = new Set();
  return list.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; });
}

/**
 * Photo URL: a WebP file in img/, or a photo uploaded from the editor (already a site path).
 * @param {string} name
 */
export const imgSrc = (name) => (name.startsWith('/api/files/') ? name : `img/${name}.webp`);

/**
 * '2030-01-15' → '01.15'
 * @param {string} iso
 */
export const monthDay = (iso) => iso.slice(5).replace('-', '.');

export const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
