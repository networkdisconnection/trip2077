// Image credits (IMAGE_RIGHTS_REGISTER.csv): the photos on the site are free-licensed (Wikimedia Commons,
// Flickr) and credited the way their licences ask: the original's title (CC 2.0 and 3.0 ask for
// it), author, licence with its link, the original's page, and what was changed.
// site/data/credits.json lists them; npm run data checks that every file in site/img/ is there and
// in IMAGE_RIGHTS_REGISTER.csv. Shown in the footer (IMAGE CREDITS).
import { $opt, extLink, fill, h } from './dom.js';
import { quote, tr } from './i18n.js';

/** @typedef {import('./types.js').Model} Model */
/**
 * @typedef {object} Credit
 * @property {string} img         file name in img/ without .webp
 * @property {string} [place]     the place it shows (places id)
 * @property {string} [city]      a background: BKK or PTY
 * @property {string} work        the original's title
 * @property {string} author
 * @property {string} license     e.g. "CC BY-SA 4.0"
 * @property {string} licenseUrl
 * @property {string} source      the original's page (Wikimedia Commons or Flickr)
 * @property {string} changes     crop | duotone
 */

/** The site an original's page is on, as its link reads. @param {string} url */
const site = (url) => /^https:\/\/(www\.)?flickr\.com\//.test(url) ? 'Flickr' : 'Wikimedia Commons';

/** @param {unknown} v @returns {v is Credit[]} */
const isCredits = (v) => Array.isArray(v) && v.every((x) => typeof x === 'object' && x !== null
  && ['img', 'work', 'author', 'license', 'licenseUrl', 'source', 'changes'].every((k) => typeof Reflect.get(x, k) === 'string'));

/**
 * Fill the footer's credits (fetched when the page is drawn; the list is small and the service
 * worker keeps it with the site).
 * @param {Model} D
 */
export async function renderCredits(D) {
  const box = $opt('#creditList');
  if (!box) return;
  /** @type {unknown} */
  let v = null;
  try {
    const res = await fetch('data/credits.json');
    if (res.ok) v = await res.json();
  } catch { /* offline before the service worker kept it: the list stays empty */ }
  if (!isCredits(v)) return;
  fill(box, v.map((c) => {
    const p = c.place ? D.places[c.place] : null;
    const what = p ? p.zh || p.name : c.city === 'PTY' ? tr('芭達雅背景') : tr('曼谷背景');
    const sa = /-SA\b/.test(c.license); // BY-SA, BY-NC-SA
    return h('li', null,
      h('b', null, what), ' — ', quote(c.work), ', ', tr('照片：{author}', { author: c.author }), ', ',
      extLink(c.licenseUrl, null, c.license), ', ', extLink(c.source, null, site(c.source)), ' · ',
      c.changes === 'duotone' ? tr('已裁切、縮放並改成雙色調') : tr('已裁切、縮放並轉成 WebP'),
      sa ? tr('；修改後的照片以相同授權（{license}）提供', { license: c.license }) : null);
  }));
}
