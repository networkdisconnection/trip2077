// The site's own text files (site/: HTML, code, styles, data), which every visitor can read: the
// files tools/check-public.mjs and tools/audit-public.mjs search for private words.
import fs from 'node:fs';
import path from 'node:path';

const TEXT = /\.(?:html|js|mjs|css|json|svg|webmanifest|txt)$/;

/**
 * Paths relative to site/, sorted.
 * @param {string} root  the repository
 * @returns {string[]}
 */
export function siteTextFiles(root) {
  return fs.readdirSync(path.join(root, 'site'), { recursive: true }).map((x) => String(x).replaceAll('\\', '/')).filter((f) => TEXT.test(f)).sort();
}
