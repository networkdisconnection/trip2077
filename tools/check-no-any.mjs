// Fails when a JSDoc type in site/js, site/sw.js, pb_hooks or pb_migrations uses `any` (or its JSDoc
// spelling `*`), or when a file switches type checking off (@ts-ignore, @ts-nocheck,
// @ts-expect-error). pb_hooks/lib/trip-check.js, legs.js and rail-graph.js are generated and not
// checked here.
// tsc's strict mode already rejects implicit any; this catches the explicit kind.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const DIRS = ['site/js', 'pb_hooks', 'pb_migrations'];
const FILES = ['site/sw.js'];
const SKIP = new Set(['pb_hooks/lib/trip-check.js', 'pb_hooks/lib/legs.js', 'pb_hooks/lib/rail-graph.js']);
const TAG = /@(?:type|param|arg|argument|returns?|typedef|property|prop|template|satisfies|this|enum|callback|throws|yields)\s*\{/g;

/** Balanced `{…}` starting at `open` (the index of `{`). */
function braced(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  return src.slice(open + 1);
}
const lineOf = (src, index) => src.slice(0, index).split('\n').length;

const problems = [];
const files = DIRS.flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true }).map((f) => `${d}/${String(f).replaceAll('\\', '/')}`))
  .concat(FILES).filter((f) => f.endsWith('.js') && !SKIP.has(f)).sort();
for (const file of files) {
  const src = fs.readFileSync(path.join(root, file), 'utf8');
  for (const m of src.matchAll(/@ts-(?:ignore|nocheck|expect-error)\b/g)) problems.push(`${file}:${lineOf(src, m.index)} ${m[0]}`);
  for (const c of src.matchAll(/\/\*\*[\s\S]*?\*\//g)) {
    for (const t of c[0].matchAll(TAG)) {
      const start = c.index + t.index + t[0].length - 1;
      const type = braced(src, start).replace(/\n\s*\*/g, ' ');
      if (/\bany\b/.test(type) || /(^|[<(,|\s])\*(?=$|[>),|\s[])/.test(type.trim())) problems.push(`${file}:${lineOf(src, start)} {${type.trim()}}`);
    }
  }
}
for (const p of problems) console.error(`no-any: ${p}`);
console.log(`no-any: ${problems.length} problem(s) in ${files.length} files (${[...DIRS, ...FILES].join(', ')})`);
process.exit(problems.length ? 1 : 0);
