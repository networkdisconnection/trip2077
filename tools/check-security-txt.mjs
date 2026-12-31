// security.txt (RFC 9116, README 安全設定) and the PGP key it names, both served to everyone:
// fields by their English names (Cloudflare's dashboard in Chinese shows translated names, which
// no reader understands), one or more Contact, exactly one Expires that is 30 days to a year
// ahead (renew it before then), every URL on this site naming a file that is here, the key one
// armored public key block, and no private key anywhere in site/. Exit code 1 on any failure.
// Usage: node tools/check-security-txt.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteTextFiles } from './site-files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const site = path.join(root, 'site');
const HOST = 'https://trip.example.org'; // the public URL (README)
/** @type {Record<string, string>} pages nginx serves under another name (nginx/trip2077.conf) */
const ROUTES = { '/security-policy': 'security-policy.html' };
const FIELDS = ['Acknowledgments', 'Canonical', 'Contact', 'CSAF', 'Encryption', 'Expires', 'Hiring', 'Policy', 'Preferred-Languages'];
const DAY = 86400000;

/** @type {string[]} */
const errors = [];
const text = fs.readFileSync(path.join(site, '.well-known/security.txt'), 'utf8');
if (text.startsWith('\uFEFF')) errors.push('starts with a byte order mark');
if (!text.endsWith('\n')) errors.push('the last line has no line ending');

/** @type {Map<string, string[]>} */
const fields = new Map();
text.split(/\r?\n/).forEach((line, i) => {
  if (!line || line.startsWith('#')) return;
  const m = /^([^:\s]+):[ \t]*(.*)$/.exec(line);
  const name = m && FIELDS.find((f) => f.toLowerCase() === m[1].toLowerCase());
  if (!m || !name) { errors.push(`line ${i + 1} is none of ${FIELDS.join(', ')}: ${line.slice(0, 40)}`); return; }
  fields.set(name, [...(fields.get(name) ?? []), m[2]]);
});
/** @param {string} f */
const values = (f) => fields.get(f) ?? [];
/** @param {string} u  a URL on this site → the file under site/ that answers it */
const fileOf = (u) => { const p = new URL(u).pathname; return ROUTES[p] ?? p.slice(1); };

if (!values('Contact').length) errors.push('no Contact');
for (const c of values('Contact')) if (!/^(?:mailto:|tel:|https:\/\/)\S+$/.test(c)) errors.push(`Contact is not a mailto:, tel: or https:// URI: ${c}`);
for (const f of ['Expires', 'Preferred-Languages']) if (values(f).length > 1) errors.push(`more than one ${f}`);
const [expires] = values('Expires');
const at = expires && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(expires) ? Date.parse(expires) : NaN;
if (!expires) errors.push('no Expires');
else if (Number.isNaN(at)) errors.push(`Expires is not an RFC 3339 date-time: ${expires}`);
else if (at - Date.now() < 30 * DAY) errors.push(`Expires ${expires} is less than 30 days away: set a new one, less than a year ahead`);
else if (at - Date.now() > 365 * DAY) errors.push(`Expires ${expires} is more than a year away (RFC 9116 recommends less)`);
for (const f of ['Acknowledgments', 'Canonical', 'CSAF', 'Encryption', 'Hiring', 'Policy']) {
  for (const u of values(f)) {
    if (!u.startsWith('https://')) errors.push(`${f} is not an https:// URL: ${u}`);
    else if (u.startsWith(`${HOST}/`) && !fs.existsSync(path.join(site, fileOf(u)))) errors.push(`${f} ${u}: site/${fileOf(u)} does not exist`);
  }
}
if (!values('Canonical').includes(`${HOST}/.well-known/security.txt`)) errors.push(`no Canonical ${HOST}/.well-known/security.txt`);

// the key it names: one public key, nothing else
for (const u of values('Encryption').filter((x) => x.startsWith(`${HOST}/`))) {
  const file = path.join(site, fileOf(u));
  if (!fs.existsSync(file)) continue; // reported above
  const key = fs.readFileSync(file, 'utf8').trim();
  if (!key.startsWith('-----BEGIN PGP PUBLIC KEY BLOCK-----') || !key.endsWith('-----END PGP PUBLIC KEY BLOCK-----') || key.split('-----BEGIN ').length !== 2) errors.push(`site/${fileOf(u)} is not one armored PGP public key block`);
}
// every visitor can read site/: no private key there, of any kind
for (const f of siteTextFiles(root)) {
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY[A-Z ]*-----/.test(fs.readFileSync(path.join(site, f), 'utf8'))) errors.push(`site/${f} holds a private key`);
}

for (const e of errors) console.error(`ERROR security.txt: ${e}`);
console.log(`security.txt: ${fields.size} fields, Expires ${expires ?? '-'}; ${errors.length} problem(s)`);
process.exit(errors.length ? 1 : 0);
