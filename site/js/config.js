// What belongs to this site rather than to the code. Every visitor can read this file, so it holds
// only what they may see anyway.

/**
 * The site's Cloudflare Turnstile widget (edit/login.js): public by design, its secret is only on the
 * server. This one is Cloudflare's test key, which always passes: put your own widget's key here
 * (README 安全設定).
 */
export const SITEKEY = '1x00000000000000000000AA';

/**
 * The phone numbers a place may have: only numbers the business itself publishes, with the source.
 * A number from a booking or a host (not findable in a public listing) stays in your own notes.
 * The hotels' numbers would say where the traveller sleeps, so they are not here: they are approved
 * in pb_hooks/lib/private.js, which only PocketBase and the tools read (check.js privacy()).
 * @type {Record<string, string>}
 */
export const PUBLIC_PHONES = {
};
