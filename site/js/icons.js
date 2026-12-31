// Hand-drawn 24×24 line icons (stroke uses currentColor), built with the DOM API.
import { tr } from './i18n.js';

/** @typedef {import('./types.js').CatId} CatId */
/** @typedef {import('./types.js').Mode} Mode */
/** @typedef {[string, Record<string, string>][]} IconDef SVG child elements as [tag, attributes] */

const NS = 'http://www.w3.org/2000/svg';

/**
 * A new <svg class="i"> element for an icon (decorative: hidden from screen readers).
 * @param {IconDef} def
 * @returns {SVGSVGElement}
 */
export function svgIcon(def) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'i');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of def) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}


/** @type {Record<CatId, IconDef>} */
export const CAT_ICON = {
  eat: [['path', { d: 'M3.5 12h17c0 4.2-3.8 7.5-8.5 7.5S3.5 16.2 3.5 12Z' }], ['path', { d: 'M9 21h6' }], ['path', { d: 'M14.5 3 10.5 10M19 4.5 13 10' }]],
  cafe: [['path', { d: 'M4 9h12v4.5A5.5 5.5 0 0 1 10.5 19h-1A5.5 5.5 0 0 1 4 13.5V9Z' }], ['path', { d: 'M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16' }], ['path', { d: 'M8 3.5c-.8 1 .8 1.8 0 3M12 3.5c-.8 1 .8 1.8 0 3' }], ['path', { d: 'M3 21.5h15' }]],
  spa: [['path', { d: 'M12 20c-1.9-2.2-3-4.8-3-7.5S10.1 7 12 4.5c1.9 2.5 3 5.3 3 8s-1.1 5.3-3 7.5Z' }], ['path', { d: 'M12 20c-3.8.2-7.4-1.6-9-5.5 2.7-.6 5.4-.2 7.3 1.3' }], ['path', { d: 'M12 20c3.8.2 7.4-1.6 9-5.5-2.7-.6-5.4-.2-7.3 1.3' }]],
  shop: [['path', { d: 'M5 8h14l-1.2 12.5H6.2L5 8Z' }], ['path', { d: 'M9 10V6.5a3 3 0 0 1 6 0V10' }]],
  sight: [['path', { d: 'M12 2v3' }], ['path', { d: 'M8.5 8.5 12 5l3.5 3.5' }], ['path', { d: 'M5 13l7-5.5 7 5.5' }], ['path', { d: 'M6.5 12v8.5h11V12' }], ['path', { d: 'M10 20.5V16h4v4.5' }], ['path', { d: 'M3 20.5h18' }]],
  night: [['path', { d: 'M4 4h16l-8 9L4 4Z' }], ['path', { d: 'M12 13v7.5' }], ['path', { d: 'M8 20.5h8' }], ['path', { d: 'M15.5 4 18 1.8' }], ['path', { d: 'M7.5 7h9' }]],
  stay: [['path', { d: 'M3 19V6' }], ['path', { d: 'M3 15h18v4' }], ['path', { d: 'M21 15v-2.5A3.5 3.5 0 0 0 17.5 9H11v6' }], ['circle', { cx: '7', cy: '11.5', r: '2' }]],
  transit: [['rect', { x: '5', y: '3', width: '14', height: '15', rx: '2' }], ['path', { d: 'M5 11h14' }], ['path', { d: 'M8 18v2.5M16 18v2.5' }], ['circle', { cx: '8.5', cy: '14.5', r: '.9' }], ['circle', { cx: '15.5', cy: '14.5', r: '.9' }], ['path', { d: 'M9 6.5h6' }]],
};

/** @type {IconDef} */
const train = [['rect', { x: '6', y: '3', width: '12', height: '13', rx: '3' }], ['path', { d: 'M6 10h12' }], ['path', { d: 'M8.5 21l1.8-5M15.5 21l-1.8-5' }], ['circle', { cx: '9.5', cy: '13', r: '.8' }], ['circle', { cx: '14.5', cy: '13', r: '.8' }]];
/** @type {IconDef} */
const car = [['path', { d: 'M4 16.5V12l2.2-5h11.6L20 12v4.5' }], ['path', { d: 'M3.5 16.5h17' }], ['path', { d: 'M5.5 12h13' }], ['circle', { cx: '7.5', cy: '17', r: '1.6' }], ['circle', { cx: '16.5', cy: '17', r: '1.6' }]];

/** @type {Record<Mode, { label: string, color: string, icon: IconDef }>} */
export const MODES = {
  BTS: { label: 'BTS', color: 'var(--bts)', icon: train },
  MRT: { label: 'MRT', color: 'var(--mrt)', icon: train },
  ARL: { label: 'ARL', color: 'var(--arl)', icon: train },
  FLIGHT: { label: tr('航班'), color: 'var(--yellow)', icon: [['path', { d: 'M21 15.5v-2l-7.5-4.6V3.8a1.5 1.5 0 0 0-3 0v5.1L3 13.5v2l7.5-2.3v4.6L8.5 19.3v1.7l3.5-1 3.5 1v-1.7l-2-1.5v-4.6Z' }]] },
  GRAB: { label: 'GRAB', color: 'var(--cyan)', icon: car },
  TAXI: { label: tr('接送'), color: 'var(--cyan)', icon: car },
  MOTO: { label: tr('GRAB 機車'), color: 'var(--cyan)', icon: [['circle', { cx: '5.5', cy: '17', r: '2.5' }], ['circle', { cx: '18.5', cy: '17', r: '2.5' }], ['path', { d: 'M8 17h6.5l3-7.5H15' }], ['path', { d: 'M5.5 17l3.5-6h4.5' }]] },
  TUKTUK: { label: tr('嘟嘟車'), color: 'var(--cyan)', icon: [['path', { d: 'M4 16V9.5A3.5 3.5 0 0 1 7.5 6H15l4 6v4' }], ['path', { d: 'M3.5 16h16' }], ['path', { d: 'M12 6v6H4' }], ['circle', { cx: '7', cy: '17', r: '1.8' }], ['circle', { cx: '17', cy: '17', r: '1.8' }]] },
  SONGTHAEW: { label: tr('雙條車'), color: 'var(--cyan)', icon: [['path', { d: 'M2.5 16V8h11v8' }], ['path', { d: 'M13.5 11h4l3 3.2V16' }], ['path', { d: 'M2.5 16h18' }], ['path', { d: 'M5 8V5.5h6V8' }], ['circle', { cx: '6', cy: '17', r: '1.8' }], ['circle', { cx: '16.5', cy: '17', r: '1.8' }]] },
  BUS: { label: tr('巴士'), color: 'var(--cyan)', icon: CAT_ICON.transit },
  BOAT: { label: tr('渡輪'), color: 'var(--dim)', icon: [['path', { d: 'M3 15h18l-2.5 4.5h-13L3 15Z' }], ['path', { d: 'M6 15V9.5h9l3 5.5' }], ['path', { d: 'M9 9.5V6.5h3' }], ['path', { d: 'M2 21.5c1.7 0 1.7-1 3.3-1s1.7 1 3.4 1 1.6-1 3.3-1 1.7 1 3.3 1 1.7-1 3.4-1' }]] },
  WALK: { label: tr('步行'), color: 'var(--dim)', icon: [['circle', { cx: '13', cy: '4', r: '1.7' }], ['path', { d: 'M10.5 21.5 12.5 15 9.5 12l1.2-4.5 3.3 3.2 3 1.3' }], ['path', { d: 'M10 12.5 7.5 16' }]] },
};

/** @satisfies {Record<string, IconDef>} */
export const UI = {
  pin: [['path', { d: 'M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11Z' }], ['circle', { cx: '12', cy: '10', r: '2.3' }]],
  target: [['circle', { cx: '12', cy: '12', r: '6.5' }], ['path', { d: 'M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4' }], ['circle', { cx: '12', cy: '12', r: '1.3' }]],
  ext: [['path', { d: 'M14 4h6v6' }], ['path', { d: 'M20 4 11 13' }], ['path', { d: 'M18 14v5.5H4.5V6H10' }]],
  nav: [['path', { d: 'M20.5 3.5 3.5 10.6l7.2 2.7 2.7 7.2 7.1-17Z' }]],
  search: [['circle', { cx: '10.5', cy: '10.5', r: '6' }], ['path', { d: 'm15 15 5.5 5.5' }]],
  route: [['circle', { cx: '6', cy: '18', r: '2.3' }], ['circle', { cx: '18', cy: '6', r: '2.3' }], ['path', { d: 'M8.3 18h7.2a3 3 0 0 0 0-6h-7a3 3 0 0 1 0-6h7.2' }]],
  lock: [['rect', { x: '5', y: '10.5', width: '14', height: '10', rx: '1' }], ['path', { d: 'M8 10.5V7.5a4 4 0 0 1 8 0v3' }]],
  unlock: [['rect', { x: '5', y: '10.5', width: '14', height: '10', rx: '1' }], ['path', { d: 'M8 10.5V7.5a4 4 0 0 1 7.6-1.7' }]],
  cube: [['path', { d: 'M12 2.8 20 7v10l-8 4.2L4 17V7l8-4.2Z' }], ['path', { d: 'M4 7l8 4.2L20 7' }], ['path', { d: 'M12 11.2V21' }]],
  layers: [['path', { d: 'm12 3 9 5-9 5-9-5 9-5Z' }], ['path', { d: 'm3 13 9 5 9-5' }]],
  fit: [['path', { d: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5' }], ['circle', { cx: '12', cy: '12', r: '2.2' }]],
  log: [['path', { d: 'M6 3.5h12v17H6z' }], ['path', { d: 'M9 8h6M9 12h6M9 16h3.5' }]],
  chevL: [['path', { d: 'm15 5-7 7 7 7' }]],
  chevR: [['path', { d: 'm9 5 7 7-7 7' }]],
  phone: [['path', { d: 'M6.5 3.5h3l1.5 4.5-2 1.5a11 11 0 0 0 5.5 5.5l1.5-2 4.5 1.5v3a2 2 0 0 1-2 2A16.5 16.5 0 0 1 4.5 5.5a2 2 0 0 1 2-2Z' }]],
  sun: [['circle', { cx: '12', cy: '12', r: '4' }], ['path', { d: 'M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8' }]],
};
