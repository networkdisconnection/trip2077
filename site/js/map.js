// NavMap: MapLibre GL + OpenFreeMap vector tiles with a custom night style.
import { CAT_ICON, UI, svgIcon } from './icons.js';
import { arc, distM } from './geo.js';
import { closest, fill, h } from './dom.js';
import { routeOf } from './routes.js';
import { LINES, STATIONS } from './stations.js';
import { TH, tr } from './i18n.js';

/** @typedef {typeof import('maplibre-gl')} ML */
/** @typedef {import('maplibre-gl').Map} MLMap */
/** @typedef {import('maplibre-gl').Marker} MLMarker */
/** @typedef {import('maplibre-gl').Popup} MLPopup */
/** @typedef {import('maplibre-gl').StyleSpecification} StyleSpecification */
/** @typedef {import('maplibre-gl').ExpressionSpecification} ExpressionSpecification */
/** @typedef {import('maplibre-gl').GeoJSONSource} GeoJSONSource */
/** @typedef {import('./types.js').Model} Model */
/** @typedef {import('./types.js').Pin} Pin */
/** @typedef {import('./types.js').LngLat} LngLat */
/** @typedef {import('./types.js').DayFilter} DayFilter */
/** @typedef {import('./types.js').Day} Day */
/** @typedef {import('./types.js').Sector} Sector */
/** @typedef {import('./types.js').RailLine} RailLine */
/** @typedef {{ id: string, m: MLMarker, el: HTMLElement }} MarkerRef  a marker and its element */

const OFM = 'https://tiles.openfreemap.org';

/**
 * Brand colours come from the CSS palette (:root in style.css), so the map and the page
 * cannot drift apart. The other map colours are specific to the night style below.
 */
function palette() {
  const css = getComputedStyle(document.documentElement);
  /** @param {string} name @param {string} fallback */
  const v = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  return { yellow: v('--yellow', '#FCEE0A'), cyan: v('--cyan', '#00F0FF'), red: v('--red', '#FF003C'), bg: v('--bg', '#0b0b10'), text: v('--text', '#E8E8E8') };
}
/** @type {ExpressionSpecification} */
// map labels: English (Latin) names; in Thai the Thai names (in Thailand OSM's plain name is Thai)
const NAME = TH
  ? ['coalesce', ['get', 'name:th'], ['get', 'name'], ['get', 'name:en'], ['get', 'name_en'], ['get', 'name_int']]
  : ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name_int'], ['get', 'name:latin'], ['get', 'name']];

// MapLibre GL JS 6.19.0, self-hosted (files identical to the npm package; .mjs renamed to .js
// so every web server sends a JavaScript MIME type). The worker is same-origin: no blob: in CSP.
const ML_URL = new URL('../vendor/maplibre-gl-6.19.0/maplibre-gl.js', import.meta.url).href;
const ML_WORKER_URL = new URL('../vendor/maplibre-gl-6.19.0/maplibre-gl-worker.js', import.meta.url).href;

/** @type {Promise<ML> | null} */
let mlPromise = null;
let mlTries = 0;

/** Load MapLibre once (it is about 1 MB, so only when the map is needed). */
function loadMapLibre() {
  // a failed import may stay cached under its URL: a new try asks for it under a new one
  mlPromise ||= /** @type {Promise<ML>} */ (import(mlTries ? `${ML_URL}?retry=${mlTries}` : ML_URL)).then((ml) => {
    ml.setWorkerUrl(ML_WORKER_URL);
    return ml;
  }, (err) => {
    mlPromise = null;
    mlTries += 1;
    throw err;
  });
  return mlPromise;
}

/** MapLibre 6 needs WebGL 2. */
function hasWebGL2() {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}

/**
 * Filter: feature class is one of `list`.
 * @param {string[]} list
 * @returns {ExpressionSpecification}
 */
const cls = (list) => ['match', ['get', 'class'], list, true, false];
/** @type {{ 'line-join': 'round', 'line-cap': 'round' }} */
const roadLayout = { 'line-join': 'round', 'line-cap': 'round' };

/**
 * @param {string} transitUrl
 * @returns {StyleSpecification}
 */
function buildStyle(transitUrl) {
  const { yellow: YELLOW, cyan: CYAN, red: RED, bg: BG, text: TEXT } = palette();
  return {
    version: 8,
    name: 'trip2077-night',
    glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      ofm: {
        type: 'vector',
        url: `${OFM}/planet`,
        attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
      },
      // Transit lines are OpenStreetMap data too: covered by "Data from OpenStreetMap" above.
      transit: { type: 'geojson', data: transitUrl },
      // The day's routes (site/js/routes.js), computed ahead by FOSSGIS's OSRM on OpenStreetMap.
      legs: {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        attribution: `${tr('路線')} <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener noreferrer">FOSSGIS</a> <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener noreferrer">Fix the map</a>`,
      },
      arcs: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': BG } },
      { id: 'landuse', type: 'fill', source: 'ofm', 'source-layer': 'landuse', minzoom: 9, filter: cls(['residential', 'suburb', 'neighbourhood', 'commercial', 'retail', 'industrial']), paint: { 'fill-color': '#0e0e16', 'fill-opacity': 0.9 } },
      { id: 'park', type: 'fill', source: 'ofm', 'source-layer': 'park', paint: { 'fill-color': '#0a1612', 'fill-opacity': 0.9 } },
      { id: 'landcover', type: 'fill', source: 'ofm', 'source-layer': 'landcover', filter: cls(['wood', 'grass', 'wetland', 'farmland']), paint: { 'fill-color': '#0b1310', 'fill-opacity': 0.55 } },
      { id: 'water', type: 'fill', source: 'ofm', 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': '#04131a' } },
      { id: 'water-edge', type: 'line', source: 'ofm', 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'line-color': CYAN, 'line-opacity': 0.18, 'line-width': 0.7 } },
      { id: 'waterway', type: 'line', source: 'ofm', 'source-layer': 'waterway', paint: { 'line-color': '#0a3543', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.4, 14, 2.2] } },
      { id: 'aeroway', type: 'fill', source: 'ofm', 'source-layer': 'aeroway', filter: ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false], paint: { 'fill-color': '#14141e' } },
      { id: 'runway', type: 'line', source: 'ofm', 'source-layer': 'aeroway', filter: cls(['runway', 'taxiway']), paint: { 'line-color': '#262a3c', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 15, 14] } },
      { id: 'rail', type: 'line', source: 'ofm', 'source-layer': 'transportation', minzoom: 9, filter: cls(['rail', 'transit']), paint: { 'line-color': '#3a3f57', 'line-width': 1, 'line-dasharray': [3, 2] } },
      { id: 'road-path', type: 'line', source: 'ofm', 'source-layer': 'transportation', minzoom: 15, filter: cls(['path']), paint: { 'line-color': CYAN, 'line-opacity': 0.09, 'line-width': 0.8, 'line-dasharray': [2, 2] } },
      { id: 'road-minor', type: 'line', source: 'ofm', 'source-layer': 'transportation', minzoom: 12.5, filter: cls(['minor', 'service', 'track', 'street', 'street_limited']), layout: roadLayout, paint: { 'line-color': CYAN, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 12.5, 0.06, 16, 0.24], 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12.5, 0.4, 18, 6] } },
      { id: 'road-mid', type: 'line', source: 'ofm', 'source-layer': 'transportation', minzoom: 9, filter: cls(['secondary', 'tertiary']), layout: roadLayout, paint: { 'line-color': CYAN, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.14, 14, 0.42], 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 9, 0.4, 18, 9] } },
      { id: 'road-major-glow', type: 'line', source: 'ofm', 'source-layer': 'transportation', filter: cls(['motorway', 'trunk', 'primary']), layout: roadLayout, paint: { 'line-color': CYAN, 'line-opacity': 0.16, 'line-blur': 4, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 6, 2, 18, 26] } },
      { id: 'road-major', type: 'line', source: 'ofm', 'source-layer': 'transportation', filter: cls(['motorway', 'trunk', 'primary']), layout: roadLayout, paint: { 'line-color': CYAN, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.35, 12, 0.72], 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 6, 0.5, 18, 10] } },
      { id: 'building-flat', type: 'fill', source: 'ofm', 'source-layer': 'building', minzoom: 13, layout: { visibility: 'none' }, paint: { 'fill-color': '#2a0611', 'fill-outline-color': 'rgba(255,0,60,0.5)', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14, 0.95] } },
      {
        id: 'building-3d', type: 'fill-extrusion', source: 'ofm', 'source-layer': 'building', minzoom: 13, filter: ['!', ['has', 'hide_3d']],
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#2b0510', 30, '#5e0820', 90, '#b0002c', 220, RED],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, ['coalesce', ['get', 'render_height'], 0]],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.82,
          'fill-extrusion-vertical-gradient': true,
        },
      },
      { id: 'transit-glow', type: 'line', source: 'transit', filter: ['has', 'line'], layout: roadLayout, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 15, 14], 'line-blur': ['interpolate', ['linear'], ['zoom'], 8, 2, 15, 9], 'line-opacity': 0.42 } },
      { id: 'transit-line', type: 'line', source: 'transit', filter: ['has', 'line'], layout: roadLayout, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.3, 15, 3.8] } },
      { id: 'transit-stn', type: 'circle', source: 'transit', minzoom: 11.5, filter: ['has', 'name'], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11.5, 2, 16, 5.5], 'circle-color': BG, 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11.5, 1, 16, 2.2] } },
      // routes: car yellow (paler where it only stands in for a bus or tuk-tuk), rail in the line's
      // colour, walks dotted; legs without a route keep the dashed arc, marked 示意
      { id: 'leg-glow', type: 'line', source: 'legs', layout: roadLayout, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 16, 13], 'line-blur': 5, 'line-opacity': ['case', ['get', 'approx'], 0.18, 0.34] } },
      { id: 'leg-line', type: 'line', source: 'legs', filter: ['!=', ['get', 'k'], 'walk'], layout: roadLayout, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 16, 4.6], 'line-opacity': ['case', ['get', 'approx'], 0.55, 0.95] } },
      { id: 'leg-walk', type: 'line', source: 'legs', filter: ['==', ['get', 'k'], 'walk'], layout: roadLayout, paint: { 'line-color': TEXT, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.6, 16, 3.4], 'line-dasharray': [0.2, 2], 'line-opacity': 0.9 } },
      { id: 'arc-glow', type: 'line', source: 'arcs', layout: { 'line-cap': 'round' }, paint: { 'line-color': YELLOW, 'line-width': 7, 'line-blur': 6, 'line-opacity': 0.3 } },
      { id: 'arc-line', type: 'line', source: 'arcs', paint: { 'line-color': YELLOW, 'line-width': 2, 'line-dasharray': [2, 1.6], 'line-opacity': 0.95 } },
      { id: 'arc-label', type: 'symbol', source: 'arcs', layout: { 'symbol-placement': 'line-center', 'text-field': tr('示意'), 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-letter-spacing': 0.1 }, paint: { 'text-color': YELLOW, 'text-halo-color': BG, 'text-halo-width': 1.8 } },
      { id: 'label-road', type: 'symbol', source: 'ofm', 'source-layer': 'transportation_name', minzoom: 14.5, filter: cls(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']), layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-letter-spacing': 0.05, 'text-max-angle': 30 }, paint: { 'text-color': '#8a93a6', 'text-halo-color': BG, 'text-halo-width': 1.4 } },
      { id: 'label-water', type: 'symbol', source: 'ofm', 'source-layer': 'water_name', minzoom: 10, filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 11, 'text-letter-spacing': 0.14 }, paint: { 'text-color': '#3f8090', 'text-halo-color': BG, 'text-halo-width': 1.2 } },
      { id: 'label-stn', type: 'symbol', source: 'transit', minzoom: 13, filter: ['has', 'name'], layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 0.9], 'text-anchor': 'top', 'text-transform': 'uppercase', 'text-letter-spacing': 0.06, 'text-optional': true, 'text-padding': 4 }, paint: { 'text-color': '#cdd2df', 'text-halo-color': BG, 'text-halo-width': 1.6 } },
      { id: 'label-hood', type: 'symbol', source: 'ofm', 'source-layer': 'place', minzoom: 12, filter: cls(['suburb', 'quarter', 'neighbourhood']), layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-transform': 'uppercase', 'text-letter-spacing': 0.18, 'text-max-width': 8 }, paint: { 'text-color': '#7c8296', 'text-halo-color': BG, 'text-halo-width': 1.4 } },
      { id: 'label-town', type: 'symbol', source: 'ofm', 'source-layer': 'place', minzoom: 8, filter: cls(['town', 'village']), layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 8, 10, 13, 13], 'text-transform': 'uppercase', 'text-letter-spacing': 0.16 }, paint: { 'text-color': '#a3a9ba', 'text-halo-color': BG, 'text-halo-width': 1.5 } },
      { id: 'label-city', type: 'symbol', source: 'ofm', 'source-layer': 'place', filter: cls(['city']), layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 5, 12, 12, 20], 'text-transform': 'uppercase', 'text-letter-spacing': 0.32 }, paint: { 'text-color': TEXT, 'text-halo-color': BG, 'text-halo-width': 2 } },
    ],
  };
}

/**
 * Map area name for the HUD: the first rule in trip.json map.sectors that matches.
 * @param {import('./types.js').Sector[]} sectors
 * @param {number} lat
 * @param {number} lng
 * @param {number} zoom
 */
function sectorOf(sectors, lat, lng, zoom) {
  const hit = sectors.find((s) => (s.belowZoom === undefined || zoom < s.belowZoom)
    && (s.minLat === undefined || lat >= s.minLat) && (s.maxLat === undefined || lat < s.maxLat)
    && (s.minLng === undefined || lng > s.minLng) && (s.maxLng === undefined || lng < s.maxLng));
  return hit ? hit.name : '';
}

/**
 * The areas a day goes through, in order ("BANGKOK → PATTAYA"); the zoom rules do not apply.
 * @param {Sector[]} sectors
 * @param {Day} day
 */
function daySectors(sectors, day) {
  /** @type {string[]} */
  const names = [];
  for (const p of day.pins) {
    const n = sectorOf(sectors, p.pos[1], p.pos[0], Infinity);
    if (n && !names.includes(n)) names.push(n);
  }
  return names.join(' → ');
}

/**
 * A paint value times k (at most max): a number, the output stops of an interpolate (a zoom
 * expression cannot sit inside another one), or any other expression inside a product.
 * @param {unknown} v
 * @param {number} k
 * @param {number} max
 * @returns {unknown}
 */
function scaled(v, k, max) {
  if (typeof v === 'number') return Math.min(max, v * k);
  if (Array.isArray(v) && v[0] === 'interpolate') return v.map((x, i) => (i >= 4 && i % 2 === 0 && typeof x === 'number' ? Math.min(max, x * k) : x));
  if (Array.isArray(v)) return ['min', max, ['*', k, v]];
  return v;
}

/**
 * While one day is shown: the roads fade to about 35 % and that day's routes get thicker, with
 * a wider, brighter glow. [layer, property, factor, at most]
 * @typedef {'line-opacity' | 'line-width' | 'line-blur'} LookProp
 * @type {[string, LookProp, number, number][]}
 */
const DAY_LOOK = [
  ...['road-path', 'road-minor', 'road-mid', 'road-major-glow', 'road-major'].map((id) => /** @type {[string, LookProp, number, number]} */ ([id, 'line-opacity', 0.35, 1])),
  ['leg-line', 'line-width', 1.5, 99],
  ['leg-walk', 'line-width', 1.4, 99],
  ['leg-glow', 'line-width', 1.8, 99],
  ['leg-glow', 'line-blur', 1.6, 99],
  ['leg-glow', 'line-opacity', 1.6, 0.6],
];

/** Opacity of the rail lines a shown day does not ride. */
const RAIL_DIM = 0.3;

/**
 * Rail lines a day rides: from its routes once they are in, otherwise from the stations of its
 * BTS / MRT / ARL legs (the line both are on, or both stations' lines for a change of line).
 * @param {Day} day
 */
function ridden(day) {
  /** @type {Set<string>} */
  const out = new Set();
  for (const leg of day.legs) {
    if (!leg.fromSt || !leg.toSt) continue;
    let found = false;
    for (const p of routeOf(leg.key)?.parts || []) if (p.k === 'rail') { out.add(p.line); found = true; }
    if (found) continue;
    const a = STATIONS[leg.fromSt]?.lines || [];
    const b = STATIONS[leg.toSt]?.lines || [];
    const both = a.filter((x) => b.includes(x));
    for (const x of both.length ? both : [...a, ...b]) out.add(x);
  }
  return out;
}

/** 3D / legend / fit buttons, as a MapLibre control. */
class HudControl {
  /** @param {NavMap} nav */
  constructor(nav) {
    this.nav = nav;
    /** @type {HTMLElement | null} */
    this.el = null;
  }

  onAdd() {
    const el = h('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group t2077-ctrl' },
      h('button', { type: 'button', 'data-a': '3d', 'aria-pressed': String(this.nav.is3D), title: tr('3D 建築開關'), 'aria-label': tr('3D 建築開關') }, '3D'),
      h('button', { type: 'button', 'data-a': 'legend', 'aria-expanded': 'false', 'aria-controls': 'legend', title: tr('圖例'), 'aria-label': tr('圖例') }, svgIcon(UI.layers)),
      h('button', { type: 'button', 'data-a': 'fit', title: tr('顯示目前篩選的全部地點'), 'aria-label': tr('顯示全部地點') }, svgIcon(UI.fit)));
    el.addEventListener('click', (e) => {
      const b = closest(e, 'button');
      if (!b) return;
      if (b.dataset.a === '3d') this.nav.set3D(!this.nav.is3D);
      else if (b.dataset.a === 'legend') this.nav.toggleLegend();
      else this.nav.fit();
    });
    this.el = el;
    return el;
  }

  onRemove() { this.el?.remove(); }

  sync() {
    this.el?.querySelector('[data-a="3d"]')?.setAttribute('aria-pressed', String(this.nav.is3D));
    this.el?.querySelector('[data-a="legend"]')?.setAttribute('aria-expanded', String(!this.nav.legendEl.hidden));
  }
}

/**
 * @typedef {object} NavMapOptions
 * @property {HTMLElement} container
 * @property {Model} data
 * @property {boolean} is3D
 * @property {HTMLElement} legendEl
 * @property {{ sector: HTMLElement, coords: HTMLElement }} hudEls
 * @property {(pinId: string, filter: DayFilter) => Node} popupContent
 * @property {() => void} [onReady]
 * @property {(msg: string, soft?: boolean) => void} [onError]
 * @property {(on: boolean) => void} [onToggle3D]
 * @property {(msg: string | null) => void} [onWarn]   map data trouble (null: resolved)
 * @property {(pinId: string) => void} [onMarker]          marker clicked
 * @property {(day: number, uid: string) => void} [onGoto]  popup "日誌" button
 */

export class NavMap {
  /** @param {NavMapOptions} o */
  constructor(o) {
    this.container = o.container;
    this.data = o.data;
    this.is3D = o.is3D;
    this.legendEl = o.legendEl;
    this.hudEls = o.hudEls;
    this.popupContent = o.popupContent;
    this.onReady = o.onReady;
    this.onError = o.onError;
    this.onToggle3D = o.onToggle3D;
    this.onWarn = o.onWarn;
    this.onMarker = o.onMarker;
    this.onGoto = o.onGoto;
    /** @type {MarkerRef[]} the markers on the map now: one day's or ALL's */
    this.markers = [];
    /**
     * Every set of markers made so far, kept: a day's (numbered, by day) and ALL's (by category).
     * Each is made the first time it is shown; switching only takes one set off the map and puts
     * the other on. (Markers left on the map and only hidden would still be moved on every frame
     * of a camera flight.)
     * @type {Map<DayFilter, MarkerRef[]>}
     */
    this.markerSets = new Map();
    /** @type {Map<number, LngLat[]>} each day's route and arc points, for framing (drawLegs) */
    this.dayPtsBy = new Map();
    /** @type {DayFilter | null} */
    this.filter = null;
    this.ready = false;
    /** @type {DayFilter | null} */
    this.pending = null;
    /** @type {string | null} */
    this.pendingFocus = null;
    this.label = '';
    /** @type {Promise<NavMap> | null} */
    this.initP = null;
    /** loading MapLibre failed in a way a new try can fix (not missing WebGL 2) */
    this.retryable = false;
    /** @type {ML | null} */
    this.ml = null;
    /** @type {MLMap | null} */
    this.map = null;
    /** @type {HudControl | null} */
    this.ctrl = null;
    /** @type {MLPopup | null} */
    this.popup = null;
    this.raf = 0;
    this.sector = '';
    /** the day's areas while a day is shown (the HUD keeps it while the map moves) */
    this.daySector = '';
    /** @type {LngLat[]} the shown day's route and arc points */
    this.dayPts = [];
    /** @type {Map<string, unknown>} paint values before DAY_LOOK */
    this.basePaint = new Map();
    this.fitSeq = 0;
  }

  /**
   * Switch DAY_LOOK on or off.
   * @param {boolean} on
   */
  dayLook(on) {
    const map = this.map;
    if (!map) return;
    for (const [id, prop, k, max] of DAY_LOOK) {
      if (!map.getLayer(id)) continue;
      const key = `${id}|${prop}`;
      if (!this.basePaint.has(key)) this.basePaint.set(key, map.getPaintProperty(id, prop));
      const base = this.basePaint.get(key);
      if (base === undefined) continue;
      map.setPaintProperty(id, prop, /** @type {never} */ (on ? scaled(base, k, max) : base));
    }
  }

  /** Load MapLibre and create the map once; later calls return the same promise. */
  init() {
    if (this.initP) return this.initP;
    if (!hasWebGL2()) {
      this.onError?.(tr('這個瀏覽器不支援 WebGL 2，無法顯示地圖。'));
      this.initP = Promise.reject(new Error('no webgl2'));
      this.initP.catch(() => {});
      return this.initP;
    }
    this.initP = loadMapLibre().then((ml) => this.create(ml));
    this.initP.catch((err) => {
      console.warn('[map]', err);
      // MapLibre throws GPUInitializationError when WebGL 2 is listed but cannot start.
      const gpu = err instanceof Error && err.name === 'GPUInitializationError';
      if (!gpu) this.retryable = true;
      this.onError?.(gpu ? tr('這個裝置無法啟動 WebGL 2，地圖無法顯示。') : tr('地圖程式載入失敗，連上網路後自動重試。'));
    });
    return this.initP;
  }

  /** Back online: start again if loading MapLibre had failed. */
  retry() {
    if (this.ready || !this.retryable) return null;
    this.retryable = false;
    this.initP = null;
    return this.init();
  }

  /**
   * @param {ML} ml
   * @returns {Promise<NavMap>}
   */
  create(ml) {
    this.ml = ml;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const transitUrl = new URL('data/transit.json', document.baseURI).href;
    const map = new ml.Map({
      container: this.container,
      style: buildStyle(transitUrl),
      center: this.data.map.center,
      zoom: this.data.map.zoom,
      pitch: this.is3D ? 50 : 0,
      bearing: this.is3D ? -12 : 0,
      maxPitch: 70,
      attributionControl: false,
      cooperativeGestures: coarse,
      fadeDuration: 150,
      locale: {
        'Map.Title': tr('行程地圖'),
        'NavigationControl.ZoomIn': tr('放大'),
        'NavigationControl.ZoomOut': tr('縮小'),
        'NavigationControl.ResetBearing': tr('重設方位'),
        'AttributionControl.ToggleAttribution': tr('地圖來源'),
        'Popup.Close': tr('關閉'),
        'CooperativeGesturesHandler.WindowsHelpText': tr('按住 Ctrl 再滾動來縮放地圖'),
        'CooperativeGesturesHandler.MacHelpText': tr('按住 ⌘ 再滾動來縮放地圖'),
        'CooperativeGesturesHandler.MobileHelpText': tr('用兩指移動地圖'),
      },
    });
    this.map = map;
    const ctrl = new HudControl(this);
    this.ctrl = ctrl;
    map.addControl(ctrl, 'top-right');
    map.addControl(new ml.NavigationControl({ visualizePitch: true }), 'top-right');
    // Always expanded: the © OpenMapTiles / OpenStreetMap credit must stay visible (#6).
    map.addControl(new ml.AttributionControl({ compact: false }), 'bottom-right');
    map.on('move', () => this.hud());
    // Source errors carry the source id: TileJSON or tile failures ('ofm'), rail lines ('transit').
    let lastTileError = 0;
    let transitFailed = false;
    map.on('error', (e) => {
      const sourceId = Reflect.get(e, 'sourceId');
      console.warn('[map]', sourceId || '', e.error?.message || e);
      if (sourceId === 'ofm') {
        lastTileError = Date.now();
        this.onWarn?.(navigator.onLine === false ? tr('目前離線：地圖圖磚連上網路後自動重試，標點和日誌仍可使用。') : tr('地圖圖磚載入失敗（連不到 OpenFreeMap），標點和日誌仍可使用。'));
      } else if (sourceId === 'transit') {
        transitFailed = true;
        this.onWarn?.(tr('軌道路線載入失敗，連上網路後自動重試；其他地圖內容不受影響。'));
      }
    });
    // back online: what failed loads again (tiles from the TileJSON, the rail lines)
    window.addEventListener('online', () => {
      if (lastTileError) /** @type {import('maplibre-gl').VectorTileSource | undefined} */ (map.getSource('ofm'))?.setUrl(`${OFM}/planet`);
      if (transitFailed) { transitFailed = false; /** @type {GeoJSONSource | undefined} */ (map.getSource('transit'))?.setData(transitUrl); }
    });
    document.addEventListener('trip2077:routes', () => this.drawLegs());
    map.on('sourcedata', (e) => {
      // a tile arrived and nothing failed for a few seconds: the connection is back
      if (e.sourceId === 'ofm' && Reflect.get(e, 'tile') && Date.now() - lastTileError > 3000) this.onWarn?.(null);
    });

    return new Promise((resolve) => {
      const timer = setTimeout(() => { if (!this.ready) this.onError?.(navigator.onLine === false ? tr('目前離線，地圖連上網路後自動重試。') : tr('地圖圖磚載入很慢或失敗，請確認網路可以連到 OpenFreeMap。'), true); }, 20000);
      map.on('load', () => {
        clearTimeout(timer);
        this.ready = true;
        this.set3D(this.is3D, true);
        this.onReady?.();
        this.hud();
        this.drawLegs();
        if (this.pending !== null) this.show(this.pending, this.label);
        if (this.pendingFocus) { const id = this.pendingFocus; this.pendingFocus = null; setTimeout(() => this.focus(id), 350); }
        resolve(this);
      });
    });
  }

  /**
   * Every day's routes, and arcs for the legs that have none (not computable, not computed yet,
   * or the routes did not load) and for changes of place without a move item, each line tagged
   * with its day. Loaded into the map once, and again when the routes come in; which day shows
   * is up to the layers' filters (legFilter).
   */
  drawLegs() {
    const map = this.map;
    if (!this.ready || !map) return;
    /** @type {import('geojson').Feature<import('geojson').LineString>[]} */
    const lines = [];
    /** @type {import('geojson').Feature<import('geojson').LineString>[]} */
    const arcs = [];
    const { yellow, text } = palette();
    this.dayPtsBy.clear();
    for (const day of this.data.days) {
      /** @type {LngLat[]} */
      const pts = [];
      /** @param {LngLat} a @param {LngLat} b */
      const addArc = (a, b) => {
        if (distM(a, b) <= 80) return;
        const c = arc(a, b);
        arcs.push({ type: 'Feature', properties: { day: day.n }, geometry: { type: 'LineString', coordinates: c } });
        pts.push(...c);
      };
      for (const leg of day.legs) {
        const r = routeOf(leg.key);
        if (!r) {
          if (leg.a && leg.b) addArc(leg.a.ll, leg.b.ll);
          continue;
        }
        for (const p of r.parts) {
          if (p.k === 'x') continue;
          const color = p.k === 'rail' ? LINES[p.line]?.color || text : p.k === 'car' ? yellow : text;
          lines.push({ type: 'Feature', properties: { day: day.n, k: p.k, color, approx: p.k === 'car' && leg.approx }, geometry: { type: 'LineString', coordinates: p.c } });
          pts.push(...p.c);
        }
      }
      for (const g of day.gaps) addArc(g.a.ll, g.b.ll);
      this.dayPtsBy.set(day.n, pts);
    }
    /** @type {GeoJSONSource | undefined} */ (map.getSource('legs'))?.setData({ type: 'FeatureCollection', features: lines });
    /** @type {GeoJSONSource | undefined} */ (map.getSource('arcs'))?.setData({ type: 'FeatureCollection', features: arcs });
    this.legFilter();
  }

  /**
   * Show the routes and arcs of the day picked (none in ALL): the layers' filters change, the
   * data stays. Also the rail look and the points to frame.
   */
  legFilter() {
    const map = this.map;
    if (!this.ready || !map) return;
    const n = typeof this.filter === 'number' ? this.filter : 0;
    /** @type {ExpressionSpecification} */
    const isDay = ['==', ['get', 'day'], n];
    map.setFilter('leg-glow', isDay);
    map.setFilter('leg-line', ['all', ['!=', ['get', 'k'], 'walk'], isDay]);
    map.setFilter('leg-walk', ['all', ['==', ['get', 'k'], 'walk'], isDay]);
    for (const id of ['arc-glow', 'arc-line', 'arc-label']) map.setFilter(id, isDay);
    this.dayPts = this.dayPtsBy.get(n) || [];
    this.railLook(n ? this.data.days[n - 1] : null);
  }

  /**
   * On a day view, the rail lines (and their stations) that the day does not ride fade to
   * RAIL_DIM, so a line on the map is not taken for that day's route: the airport line on the
   * arrival day, which goes by car. ALL shows every line as it is.
   * @param {Day | null} day
   */
  railLook(day) {
    const map = this.map;
    if (!map?.getLayer('transit-line')) return;
    /** @type {RailLine[] | null} */
    let used = null;
    if (day) {
      used = [];
      for (const k of ridden(day)) if (LINES[k]) used.push(LINES[k]);
    }
    /**
     * @param {string} prop    feature property that tells the line apart
     * @param {string[]} values its values for the lines ridden
     * @param {number} on      opacity of a ridden line (and of every line in ALL)
     * @returns {number | ExpressionSpecification}
     */
    const look = (prop, values, on) => {
      if (!used) return on;
      return values.length ? ['match', ['get', prop], values, on, on * RAIL_DIM] : on * RAIL_DIM;
    };
    const names = used ? used.map((l) => l.name) : [];
    const colors = used ? used.map((l) => l.color) : []; // a station has its line's colour
    map.setPaintProperty('transit-line', 'line-opacity', look('line', names, 1));
    map.setPaintProperty('transit-glow', 'line-opacity', look('line', names, 0.42));
    map.setPaintProperty('transit-stn', 'circle-opacity', look('color', colors, 1));
    map.setPaintProperty('transit-stn', 'circle-stroke-opacity', look('color', colors, 1));
    map.setPaintProperty('label-stn', 'text-opacity', look('color', colors, 1));
  }

  /**
   * Show one day's numbered stops and routes, or every place by category.
   * @param {DayFilter} filter
   * @param {string} [label]
   */
  show(filter, label = '') {
    this.filter = filter;
    this.label = label;
    const map = this.map;
    if (!this.ready || !map) { this.pending = filter; return; }
    this.pending = null;
    this.popup?.remove();
    const next = this.markerSet(filter);
    if (next !== this.markers) {
      this.markers.forEach((x) => x.m.remove());
      next.forEach((x) => { x.el.classList.remove('on'); x.m.addTo(map); });
      this.markers = next;
    }
    this.legFilter();
    this.dayLook(filter !== 'all');
    this.daySector = filter === 'all' ? '' : daySectors(this.data.map.sectors, this.data.days[filter - 1]);
    this.sectorHud(true);
    this.fit();
  }

  /**
   * The markers for a filter (not on the map yet), made the first time they are asked for.
   * @param {DayFilter} filter
   * @returns {MarkerRef[]}
   */
  markerSet(filter) {
    const known = this.markerSets.get(filter);
    if (known) return known;
    /** @type {MarkerRef[]} */
    const set = [];
    if (filter === 'all') {
      for (const pin of this.data.allPins) set.push(this.catMarker(pin));
    } else {
      /** @type {LngLat[]} */
      const placed = [];
      for (const pin of this.data.days[filter - 1].pins) {
        /** @type {[number, number]} */
        let off = [0, 0];
        for (const q of placed) if (distM(q, pin.pos) < 60) off = [off[0] + 18, off[1] - 16];
        placed.push(pin.pos);
        set.push(this.dayMarker(pin, off));
      }
    }
    this.markerSets.set(filter, set);
    return set;
  }

  /**
   * @param {Pin} pin
   * @param {[number, number]} offset
   */
  dayMarker(pin, offset) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `mk${pin.hq ? ' hq' : ''}`;
    el.dataset.pin = pin.id;
    el.setAttribute('aria-label', `${pin.hq ? tr('住宿') : tr('第 {n} 站', { n: pin.label })} ${pin.name}`);
    el.append(h('b', null, pin.label), h('span', { class: 'mk-label' }, pin.short));
    return this.marker(el, pin, offset);
  }

  /** @param {Pin} pin */
  catMarker(pin) {
    const cat = this.data.cats[pin.cat];
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'mk-cat';
    el.style.setProperty('--c', cat.color);
    el.dataset.pin = pin.id;
    el.setAttribute('aria-label', `${cat.zh} ${pin.name}`);
    el.append(svgIcon(CAT_ICON[pin.cat] || CAT_ICON.sight));
    return this.marker(el, pin, [0, 0]);
  }

  /**
   * @param {HTMLElement} el
   * @param {Pin} pin
   * @param {[number, number]} offset
   * @returns {MarkerRef}
   */
  marker(el, pin, offset) {
    const ml = /** @type {ML} */ (this.ml);
    const m = new ml.Marker({ element: el, anchor: 'center', offset }).setLngLat(pin.pos);
    el.addEventListener('click', (ev) => { ev.stopPropagation(); this.select(pin.id, true); });
    return { id: pin.id, m, el };
  }

  /** @param {string} id */
  highlight(id) {
    this.markers.forEach((x) => x.el.classList.toggle('on', x.id === id));
  }

  /**
   * Open the popup for a marker.
   * @param {string} id
   * @param {boolean} fromMarker
   */
  select(id, fromMarker) {
    const mk = this.markers.find((x) => x.id === id);
    if (!mk || !this.ml || !this.map || this.filter === null) return;
    this.highlight(id);
    this.popup?.remove();
    const popup = new this.ml.Popup({ offset: 20, maxWidth: '270px', focusAfterOpen: false, className: 't2077-pop' })
      .setLngLat(mk.m.getLngLat())
      .setDOMContent(this.popupContent(id, this.filter))
      .addTo(this.map);
    popup.getElement().addEventListener('click', (e) => {
      const b = closest(e, '[data-goto]');
      if (b) this.onGoto?.(Number(b.dataset.goto), b.dataset.item || '');
    });
    popup.on('close', () => { if (this.popup === popup) mk.el.classList.remove('on'); });
    this.popup = popup;
    if (fromMarker) this.onMarker?.(id);
  }

  /**
   * Fly to a marker and open its popup.
   * @param {string} id
   */
  focus(id) {
    const map = this.map;
    if (!this.ready || !map) { this.pendingFocus = id; return; }
    const mk = this.markers.find((x) => x.id === id);
    if (!mk) return;
    this.fitSeq += 1; // a framing still waiting to zoom out (fit) is off
    map.flyTo({
      center: mk.m.getLngLat(),
      zoom: Math.max(map.getZoom(), 15.2),
      pitch: this.is3D ? 55 : 0,
      bearing: this.is3D ? map.getBearing() : 0,
      speed: 1.4,
      curve: 1.4,
      essential: false,
    });
    this.select(id, false);
  }

  /** Frame every marker of the current filter. */
  fit() {
    const map = this.map;
    const ml = this.ml;
    if (!this.ready || !map || !ml) return;
    /** @type {Pin[]} */
    let pins = [];
    if (this.filter === 'all') pins = this.data.allPins;
    else if (this.filter !== null) pins = this.data.days[this.filter - 1]?.pins || [];
    const stops = pins.map((p) => p.pos);
    // a day: its routes too (a bus line can bow out past the stops)
    const pts = this.filter === 'all' ? stops : [...stops, ...this.dayPts];
    if (!pts.length) return;
    // a new framing: whatever an earlier one still meant to do is off
    const seq = ++this.fitSeq;
    const pitch = this.is3D ? 45 : 0;
    const bearing = this.is3D ? -12 : 0;
    if (pts.length === 1) {
      map.flyTo({ center: pts[0], zoom: 13.6, pitch, bearing, essential: false });
      return;
    }
    const b = new ml.LngLatBounds(pts[0], pts[0]);
    pts.forEach((p) => b.extend(p));
    const narrow = this.container.clientWidth < 560;
    const padding = narrow ? { top: 72, bottom: 56, left: 40, right: 64 } : { top: 90, bottom: 70, left: 80, right: 100 };
    const cam = map.cameraForBounds(b, { padding, maxZoom: 15.4, bearing });
    if (!cam) return;
    map.flyTo({ ...cam, pitch, bearing, speed: 1.3, essential: false });
    // cameraForBounds frames a flat map; tilted (3D) the near edge shows less, so stops at the
    // bottom (Pattaya on day 8) could end up off screen. Once there, zoom out until all show.
    // Not from inside moveend: that event also fires when another move (focus) cuts this one
    // short, and starting a camera move there broke MapLibre's own animation (_onEaseFrame).
    /** @param {number} tries */
    const settle = (tries) => map.once('moveend', () => {
      if (seq !== this.fitSeq || tries > 5) return;
      const w = this.container.clientWidth;
      const hgt = this.container.clientHeight;
      const off = stops.some((p) => {
        const q = map.project(p);
        return q.x < padding.left / 2 || q.x > w - padding.right / 2 || q.y < padding.top / 2 || q.y > hgt - padding.bottom / 2;
      });
      if (!off) return;
      requestAnimationFrame(() => {
        if (seq !== this.fitSeq) return;
        map.easeTo({ zoom: map.getZoom() - 0.45, essential: false });
        settle(tries + 1);
      });
    });
    settle(0);
  }

  /**
   * @param {boolean} on
   * @param {boolean} [silent]  skip the camera animation
   */
  set3D(on, silent = false) {
    this.is3D = on;
    this.onToggle3D?.(on);
    const map = this.map;
    if (!this.ready || !map) return;
    map.setLayoutProperty('building-3d', 'visibility', on ? 'visible' : 'none');
    map.setLayoutProperty('building-flat', 'visibility', on ? 'none' : 'visible');
    if (!silent) map.easeTo({ pitch: on ? 55 : 0, bearing: on ? (map.getBearing() || -12) : 0, duration: 700, essential: false });
    this.ctrl?.sync();
  }

  /** @param {boolean} [force] */
  toggleLegend(force) {
    this.legendEl.hidden = typeof force === 'boolean' ? !force : !this.legendEl.hidden;
    this.ctrl?.sync();
    // the route planner (plan.js) shares the map's left side with the legend, one at a time
    this.legendEl.dispatchEvent(new Event('legendtoggle'));
  }

  hud() {
    const map = this.map;
    if (this.raf || !map) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      const c = map.getCenter();
      const z = map.getZoom();
      const brg = String(Math.round((map.getBearing() + 360) % 360)).padStart(3, '0');
      fill(this.hudEls.coords,
        `${Math.abs(c.lat).toFixed(4)}°${c.lat >= 0 ? 'N' : 'S'}\u00a0\u00a0${Math.abs(c.lng).toFixed(4)}°${c.lng >= 0 ? 'E' : 'W'}`,
        h('br'),
        h('span', null, `Z ${z.toFixed(1)} · BRG ${brg}° · P ${Math.round(map.getPitch())}°`));
      this.container.classList.toggle('z-lo', z < 11.6);
      this.sectorHud();
    });
  }

  /** @param {boolean} [force] */
  sectorHud(force = false) {
    const map = this.map;
    if (!map) return;
    const c = map.getCenter();
    const sector = this.daySector || sectorOf(this.data.map.sectors, c.lat, c.lng, map.getZoom());
    if (!force && sector === this.sector) return;
    this.sector = sector;
    fill(this.hudEls.sector, 'SECTOR // ', h('b', null, sector), h('br'), this.label);
  }
}
