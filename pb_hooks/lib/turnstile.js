/// <reference path="../../types/pocketbase-0.43.3.d.ts" />
// Cloudflare Turnstile on the editors' log-in (README 安全設定「Turnstile」). From outside the home
// network (through the Cloudflare tunnel) a log-in needs a fresh Turnstile token: Cloudflare's
// siteverify must answer success, the site's log-in action and one of the site's hostnames, or
// the request stops here with 403, before PocketBase looks at the password. Nothing changes on
// the home network (192.168.0.0/16): the site shows no widget
// there and a log-in works without the internet. Since 2026-12-10 this check is also what stands
// in front of the GPS position, the route planner and the place search from outside (they need an
// editor's log-in). The address is X-Real-IP, which nginx takes from the tunnel's
// CF-Connecting-IP only when that is a public address and from the connection otherwise
// (nginx/trip2077.conf $trip_client_ip): nobody outside can pass for the home network.
// TURNSTILE_SECRET is in .env (never in git), TURNSTILE_HOSTNAMES in compose.yaml; without
// either, every log-in from outside is refused. A token is good once: siteverify refuses it the
// second time (timeout-or-duplicate), so the site asks for a new one after every attempt.

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/** the action of the site's log-in widget (site/js/edit/login.js) */
const ACTION = 'login';
/** the field of the log-in request that carries the token (site/js/api.js login) */
const FIELD = 'cf-turnstile-response';
/** the home network, as in nginx's allow lists */
const HOME = /^192\.168\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

/**
 * Whether Cloudflare may be told this address as the visitor's (siteverify's remoteip): a
 * public one, not the tunnel's own gateway or any other private or local address.
 * @param {string} ip
 */
function publicIp(ip) {
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) {
    return !/^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip);
  }
  return ip.includes(':') && !/^(?:::1?$|::ffff:|f[cd]|fe[89ab])/i.test(ip);
}

/**
 * Why a siteverify answer does not let the log-in through, or '' when it does.
 * @param {unknown} answer  siteverify's JSON
 * @param {Set<string>} hosts  the site's own hostnames
 * @returns {string}
 */
function refusal(answer, hosts) {
  if (typeof answer !== 'object' || answer === null) return 'no answer';
  const r = /** @type {{ success?: unknown, action?: unknown, hostname?: unknown, 'error-codes'?: unknown }} */ (answer);
  if (r.success !== true) return `not valid (${Array.isArray(r['error-codes']) ? r['error-codes'].join(', ') : 'no error code'})`;
  if (r.action !== ACTION) return `action ${String(r.action)}`;
  if (typeof r.hostname !== 'string' || !hosts.has(r.hostname)) return `hostname ${String(r.hostname)}`;
  return '';
}

/**
 * For onRecordAuthWithPasswordRequest on editors: throws 403 unless the log-in comes from the
 * home network or carries a token siteverify accepts for this site's log-in.
 * @param {core.RecordAuthWithPasswordRequestEvent} e
 */
function check(e) {
  const ip = e.realIP();
  if (HOME.test(ip)) return;
  /** @param {string} why  for the log: never the token or the secret */
  const deny = (why) => {
    $app.logger().warn('turnstile: log-in refused', 'reason', why);
    return new ForbiddenError('The Turnstile check did not pass.');
  };
  const secret = $os.getenv('TURNSTILE_SECRET');
  const hosts = new Set(($os.getenv('TURNSTILE_HOSTNAMES') || '').split(',').map((h) => h.trim()).filter(Boolean));
  if (!secret || hosts.size === 0) throw deny('not configured (TURNSTILE_SECRET, TURNSTILE_HOSTNAMES)');
  const token = /** @type {Record<string, unknown>} */ (e.requestInfo().body)[FIELD];
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) throw deny('no token');
  /** @type {[string, string][]} */
  const fields = [['secret', secret], ['response', token]];
  if (publicIp(ip)) fields.push(['remoteip', ip]);
  /** @type {unknown} */
  let answer;
  try {
    const res = $http.send({
      url: VERIFY_URL,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: fields.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&'),
      timeout: 10,
    });
    if (res.statusCode !== 200) throw new Error(`answered ${res.statusCode}`);
    answer = res.json;
  } catch (err) {
    throw deny(`siteverify failed (${err instanceof Error ? err.message : String(err)})`);
  }
  const why = refusal(answer, hosts);
  if (why) throw deny(why);
}

module.exports = { ACTION, FIELD, HOME, publicIp, refusal, check };
