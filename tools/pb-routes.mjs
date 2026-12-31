// Every route under /api/: PocketBase's own, read from its source, and the custom ones in
// pb_hooks (README 檢查). tools/nginx-checks.mjs asks each of them from outside the home network,
// so a route that a new PocketBase version adds is checked without anyone listing it by hand.
// The source is the Go module of the version in pocketbase/Dockerfile (PB_VERSION): its zip from
// proxy.golang.org, checked against the checksum database (sum.golang.org's h1 hash of the
// module) and kept in node_modules/.cache/trip2077/. The routes: apis/base.go's NewRouter makes
// the /api group and hands it to each bind…Api(app, rg); inside those, `x := rg.Group("/…")`
// makes a group and `x.GET("…", …)` (POST, PUT, PATCH, DELETE, …) a route. A route this reader
// cannot place, or one of the routes every version has had going missing, is a problem: the
// source is laid out differently now, so read apis/*.go by hand (README 升級).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const PB_MODULE = 'ganigeorgiev.com/pocketbase/pocketbase';
const UA = { 'User-Agent': 'pocketbase-routes/3.0' };
const METHODS = 'GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|SEARCH';
// routes every version so far has: a reader that misses one no longer understands the source
const KNOWN = ['GET /api/health', 'GET /api/settings', 'GET /api/realtime', 'POST /api/collections/{collection}/auth-with-password',
  'GET /api/collections/{collection}/records/{id}', 'GET /api/files/{collection}/{recordId}/{filename}'];

/** @typedef {{ method: string, path: string, file: string }} Route */

/**
 * The files of a zip archive (stored or deflated entries), by name.
 * @param {Buffer} buf
 * @returns {Map<string, Buffer>}
 */
export function unzip(buf) {
  /** @type {Map<string, Buffer>} */
  const files = new Map();
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('not a zip archive');
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i += 1) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('broken zip archive');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error(`${name}: zip compression ${method}`);
    if (!name.endsWith('/')) files.set(name, method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data));
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return files;
}

/**
 * Go's h1 hash of a module zip (golang.org/x/mod/sumdb/dirhash, Hash1): the sha256 of the sorted
 * "<sha256 hex>  <name>\n" lines, in base64.
 * @param {Map<string, Buffer>} files
 */
export function h1(files) {
  const lines = [...files.keys()].sort().map((n) => `${crypto.createHash('sha256').update(/** @type {Buffer} */ (files.get(n))).digest('hex')}  ${n}\n`).join('');
  return `h1:${crypto.createHash('sha256').update(lines).digest('base64')}`;
}

/** @param {string} s */
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/**
 * A Go module version's files: from the cache when its hash still matches sum.golang.org's,
 * otherwise from proxy.golang.org (then cached).
 * @param {string} root  the repository
 * @param {string} mod
 * @param {string} ver  without the leading v
 * @returns {Promise<Map<string, Buffer>>}
 */
export async function goModule(root, mod, ver) {
  const lookup = await fetch(`https://sum.golang.org/lookup/${mod}@v${ver}`, { headers: UA, signal: AbortSignal.timeout(30000) });
  const want = new RegExp(`^${esc(mod)} v${esc(ver)} (h1:[A-Za-z0-9+/=]+)$`, 'm').exec(lookup.ok ? await lookup.text() : '')?.[1];
  if (!want) throw new Error(`sum.golang.org has no hash for ${mod}@v${ver} (HTTP ${lookup.status})`);
  const dir = path.join(root, 'node_modules/.cache/trip2077');
  const file = path.join(dir, `${mod.replace(/[^\w.-]+/g, '_')}@v${ver}.zip`);
  if (fs.existsSync(file)) {
    const files = unzip(fs.readFileSync(file));
    if (h1(files) === want) return files;
  }
  const res = await fetch(`https://proxy.golang.org/${mod}/@v/v${ver}.zip`, { headers: UA, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`proxy.golang.org: HTTP ${res.status} for ${mod}@v${ver}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const files = unzip(buf);
  const got = h1(files);
  if (got !== want) throw new Error(`${mod}@v${ver}: the zip's hash ${got} is not sum.golang.org's ${want}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, buf);
  return files;
}

/**
 * Every route PocketBase registers under /api (apis/*.go, tests left out).
 * @param {Map<string, Buffer>} files  the module's files
 * @returns {{ routes: Route[], problems: string[] }}
 */
export function sourceRoutes(files) {
  /** @type {string[]} */
  const problems = [];
  /** @type {Map<string, string>} */
  const src = new Map();
  for (const [n, b] of files) if (/\/apis\/[^/]+\.go$/.test(n) && !n.endsWith('_test.go')) src.set(n.slice(n.indexOf('/apis/') + 1), b.toString('utf8'));
  const base = src.get('apis/base.go') || '';
  const nr = base.slice(base.indexOf('func NewRouter('));
  // the groups NewRouter makes on the router itself, and the bind functions it hands them to
  const top = new Map([...nr.matchAll(/(\w+)\s*:=\s*pbRouter\.Group\("([^"]*)"\)/g)].map((m) => [m[1], m[2]]));
  /** @type {Map<string, string>} */
  const prefixOf = new Map();
  for (const m of nr.matchAll(/\b(bind\w+)\(app,\s*(\w+)\)/g)) { const g = top.get(m[2]); if (g !== undefined) prefixOf.set(m[1], g); }
  if (!prefixOf.size) problems.push('apis/base.go: no bind…(app, <group>) calls found in NewRouter');
  /** @type {Route[]} */
  const routes = [];
  const call = new RegExp(`(\\w+)\\s*:?=\\s*(\\w+)\\.Group\\("([^"]*)"\\)|(\\w+)\\.(${METHODS}|Any|Route)\\(\\s*(?:http\\.Method(\\w+)\\s*,\\s*|"([A-Z]+)"\\s*,\\s*)?"([^"]*)"`, 'g');
  for (const [file, text] of src) {
    for (const fm of text.matchAll(/^func (bind\w+)\(app core\.App, (\w+) \*router\.RouterGroup\[[^\]]*\]\) \{$/gm)) {
      const prefix = prefixOf.get(fm[1]);
      const end = text.indexOf('\n}\n', fm.index);
      const body = text.slice(fm.index, end < 0 ? undefined : end);
      if (prefix === undefined) {
        if (new RegExp(`\\.(?:${METHODS}|Group)\\(`).test(body)) problems.push(`${file}: ${fm[1]} registers routes, but NewRouter does not hand it a known group`);
        continue;
      }
      /** @type {Map<string, string>} the groups in this function, by variable */
      const groups = new Map([[fm[2], prefix]]);
      for (const m of body.matchAll(call)) {
        if (m[1]) {
          const parent = groups.get(m[2]);
          if (parent === undefined) problems.push(`${file}: group ${m[1]} is made from ${m[2]}, which is not a known group`);
          else groups.set(m[1], parent + m[3]);
          continue;
        }
        const on = groups.get(m[4]);
        if (on === undefined) {
          if (m[5] !== 'Any') problems.push(`${file}: ${m[5]} "${m[8]}" on ${m[4]}, which is not a known group`);
          continue;
        }
        const method = m[5] === 'Route' ? (m[6] || m[7] || '?').toUpperCase() : m[5] === 'Any' ? 'ANY' : m[5];
        routes.push({ method, path: on + m[8], file });
      }
    }
  }
  for (const want of KNOWN) if (!routes.some((r) => `${r.method} ${r.path}` === want)) problems.push(`${want} is not among the routes read from PocketBase's source: apis/*.go is laid out differently now, read it by hand (README 升級)`);
  return { routes, problems };
}

/**
 * The custom routes of pb_hooks/*.pb.js (routerAdd) and who may use them.
 * @param {string} root
 * @returns {{ method: string, path: string, guard: string, file: string }[]}
 */
export function hookRoutes(root) {
  const out = [];
  for (const f of fs.readdirSync(path.join(root, 'pb_hooks')).filter((x) => x.endsWith('.pb.js')).sort()) {
    const src = fs.readFileSync(path.join(root, 'pb_hooks', f), 'utf8');
    const starts = [...src.matchAll(/routerAdd\(\s*'([A-Z]+)'\s*,\s*'([^']+)'/g)];
    starts.forEach((m, i) => {
      const body = src.slice(m.index, starts[i + 1]?.index ?? src.length);
      const guard = /\$apis\.requireAuth\(\s*'editors'\s*\)/.test(body) ? 'editors only' : /\$apis\.requireSuperuserAuth\(/.test(body) ? 'superusers only' : 'anyone';
      out.push({ method: m[1], path: m[2], guard, file: f });
    });
  }
  return out;
}

/**
 * PocketBase's routes for the version in pocketbase/Dockerfile, and pb_hooks' own.
 * @param {string} root
 * @returns {Promise<{ version: string, routes: Route[], hooks: Route[], problems: string[] }>}
 */
export async function apiRoutes(root) {
  const version = /PB_VERSION=([\d.]+)/.exec(fs.readFileSync(path.join(root, 'pocketbase/Dockerfile'), 'utf8'))?.[1] || '';
  if (!version) return { version, routes: [], hooks: [], problems: ['pocketbase/Dockerfile: no PB_VERSION'] };
  const { routes, problems } = sourceRoutes(await goModule(root, PB_MODULE, version));
  const hooks = hookRoutes(root).map((r) => ({ method: r.method, path: r.path, file: `pb_hooks/${r.file}` }));
  return { version, routes, hooks, problems };
}
