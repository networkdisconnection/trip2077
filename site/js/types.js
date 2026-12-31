// JSDoc types for the trip data (the PocketBase trip record; mirrors schema/trip.schema.json),
// for the view model that data.js builds from it, and for the editor's API calls.
// Types only: this module has no runtime code.

/** @typedef {'SUN'|'MON'|'TUE'|'WED'|'THU'|'FRI'|'SAT'} Dow */
/** @typedef {'TPE'|'BKK'|'PTY'} City */
/** @typedef {'eat'|'cafe'|'spa'|'shop'|'sight'|'night'|'stay'|'transit'} CatId */
/** @typedef {'BTS'|'MRT'|'ARL'|'FLIGHT'|'GRAB'|'TAXI'|'MOTO'|'TUKTUK'|'SONGTHAEW'|'BUS'|'BOAT'|'WALK'} Mode */
/** @typedef {[number, number]} LngLat [longitude, latitude] */
/** @typedef {[string, string]} KV label / value pair */

/* ------------------------------------------------------------ trip data */

/**
 * @typedef {object} TripBudget
 * @property {number} twd        total budget in TWD
 * @property {number} rate       THB → TWD
 * @property {number} localThb
 * @property {number} localTwd
 * @property {number} prepaidTwd
 * @property {string} prepaidNote
 * @property {number} totalTwd
 * @property {number} leftTwd
 * @property {string} note
 */

/**
 * @typedef {object} Meta
 * @property {string} title
 * @property {string} kicker
 * @property {string} occasion       e.g. "2030 春假"
 * @property {string} sub
 * @property {string} start         YYYY-MM-DD
 * @property {string} end           YYYY-MM-DD
 * @property {number} days
 * @property {number} nights
 * @property {string} route
 * @property {string} depart        ISO 8601 with offset
 * @property {string} returnDepart  ISO 8601 with offset
 * @property {string} returnArrive  ISO 8601 with offset
 * @property {TripBudget} budget
 * @property {string[]} sources
 */

/** @typedef {{ id: CatId, zh: string, en: string, color: string }} Category */

/** @typedef {{ code: string, city: string, term?: string, time: string, plus?: '+1', place: string }} AirportEnd */

/** @typedef {{ en: string, zh: string, hud?: string }} CityInfo hud: day-header label (defaults to en) */

/**
 * One rule of the map HUD's area name; the first rule whose bounds all hold wins.
 * @typedef {{ name: string, belowZoom?: number, minLat?: number, maxLat?: number, minLng?: number, maxLng?: number }} Sector
 */
/**
 * Rail time estimate for the route planner: minutes per station travelled, per change of line.
 * @typedef {{ station: number, transfer: number }} RailTiming
 */
/** @typedef {{ center: LngLat, zoom: number, sectors: Sector[], rail: RailTiming }} MapConfig */

/**
 * @typedef {object} Flight
 * @property {'out'|'ret'} dir
 * @property {string} label
 * @property {string} zh
 * @property {string} code
 * @property {string} airline
 * @property {string} date   YYYY.MM.DD
 * @property {Dow} dow
 * @property {AirportEnd} from
 * @property {AirportEnd} to
 * @property {string} dur
 * @property {KV[]} details
 */

/**
 * @typedef {object} StayInfo
 * @property {City} city
 * @property {string} dates
 * @property {number} nights
 * @property {string} checkin
 * @property {string} checkout
 * @property {string} room
 * @property {string} breakfast
 * @property {string[]} facilities
 * @property {string[]} notes
 */

/**
 * @typedef {object} RawPlace
 * @property {string} name
 * @property {string} zh
 * @property {CatId} cat
 * @property {string} area
 * @property {string} q          Google Maps search text
 * @property {LngLat|null} [ll]
 * @property {true} [offmap]     outside the Thailand map (Taoyuan)
 * @property {true} [approx]     map position is an estimate
 * @property {string} [within]   id of the place this one is inside
 * @property {string[]} [img]    file names in img/ without .webp, or uploaded photos (/api/files/photos/…)
 * @property {string} [cost]
 * @property {string[]} [tips]
 * @property {string} [addr]
 * @property {string[]} [access]
 * @property {string} [rec]
 * @property {string} [phone]
 * @property {number[]} [refDays] days that list it as an alternative
 */

/**
 * @typedef {object} RawStop
 * @property {'stop'} k
 * @property {string} [t]       HH:MM
 * @property {-1|1} [dd]        day offset of t
 * @property {string} [tz]      UTC offset of t, e.g. +08:00
 * @property {string} h
 * @property {string} [d]
 * @property {string} [p]       place id
 * @property {CatId} [cat]
 * @property {string} [stay]
 * @property {string} [cost]
 */

/**
 * @typedef {object} RawMove
 * @property {'move'} k
 * @property {string} [t]
 * @property {-1|1} [dd]
 * @property {string} [tz]
 * @property {string} h
 * @property {string} [d]
 * @property {Mode} m
 * @property {string} [dur]
 * @property {string} [cost]
 * @property {string} [fromSt]  BTS / MRT / ARL: where you get on (site/js/stations.js)
 * @property {string} [toSt]    where you get off
 * @property {string} [from]    place id; left out: the place before the move
 * @property {string} [to]      place id; left out: the place after it
 * @property {boolean} [atStay] public copy only: starts or ends at a hotel (no line, no navigation)
 */

/**
 * @typedef {object} RawNote
 * @property {'note'} k
 * @property {string} [t]
 * @property {-1|1} [dd]
 * @property {string} [tz]
 * @property {string} h
 * @property {string} [d]
 * @property {string} [p]
 */

/** @typedef {{ k: 'alert', h: string, list: string[] }} RawAlert */
/** @typedef {RawStop|RawMove|RawNote|RawAlert} RawItem */

/** @typedef {{ hi: number, lo: number, sunset: string }} DayWx */
/** @typedef {{ total: number, rows: [string, string, number][], note?: string }} DayBudget */

/**
 * @typedef {object} RawDay
 * @property {number} n
 * @property {string} date      YYYY-MM-DD
 * @property {Dow} dow
 * @property {string} [tz]      default +07:00
 * @property {string} tab
 * @property {string} title
 * @property {string} [tag]
 * @property {string} [note]
 * @property {string} route
 * @property {City} city
 * @property {string} [base]
 * @property {string} out       HH:MM, may end in +1 / -1
 * @property {string} outL
 * @property {string} back
 * @property {string} backL
 * @property {DayWx|null} wx
 * @property {DayBudget|null} budget
 * @property {RawItem[]} items
 */

/**
 * @typedef {object} WeatherCity
 * @property {string} label
 * @property {string} range
 * @property {string} avg
 * @property {string} sunrise
 * @property {string} sunset
 * @property {string} summary
 * @property {string[]} wear
 */
/** @typedef {{ note: string } & Partial<Record<City, WeatherCity>>} Weather */

/** @typedef {{ m: string, where: string, cost: string, note: string }} AirportOption */
/** @typedef {{ id: string, name: string, color: string, rows: KV[], pay: string }} TransitSystem */
/**
 * @typedef {object} Intel
 * @property {{ title: string, time: string, options: AirportOption[] }} airport
 * @property {TransitSystem[]} systems
 * @property {string[]} tips
 */

/** @typedef {{ carry: string, checked: string, rules: string[] }} Baggage */

/** @typedef {{ id: string, t: string, ref?: string, n?: string, links?: KV[] }} TodoItem */
/** @typedef {{ h: string|null, tag?: string, items: TodoItem[] }} TodoGroup */
/** @typedef {{ id: string, title: string, en: string, src: string, open: boolean, groups: TodoGroup[] }} TodoSection */

/** @typedef {{ n: string, l: string, s?: string }} Emergency */

/**
 * @typedef {object} Trip
 * @property {Meta} meta
 * @property {Category[]} categories
 * @property {Flight[]} flights
 * @property {Record<City, CityInfo>} cities
 * @property {MapConfig} map
 * @property {string[]} stays
 * @property {Record<string, StayInfo>} stayInfo
 * @property {Record<string, RawPlace>} places
 * @property {RawDay[]} days
 * @property {Weather} weather
 * @property {Intel} intel
 * @property {Baggage} baggage
 * @property {TodoSection[]} todo
 * @property {Emergency[]} emergency
 * @property {{ th?: Record<string, string> }} [i18n]  the editors' Thai of the private strings (README 語言; not in the public copy)
 * @property {boolean} [public]  the public copy for visitors (pb_hooks/lib/public.js): hotel and flight details masked with █
 */

/* ------------------------------------------------------------ view model */

/**
 * One appearance of a place in the itinerary.
 * @typedef {object} Visit
 * @property {number} n          day number
 * @property {string} t          HH:MM or ''
 * @property {number} dd         day offset of t: -1, 0 or +1
 * @property {string|null} uid   timeline item id; null for an alternative (refDays)
 * @property {boolean} [ref]     listed as an alternative only
 */

/**
 * @typedef {RawPlace & { id: string, days: Visit[], pin: string, pos: LngLat|null }} Place
 * pin: id of the place whose map marker stands for this one (itself, or its `within` parent)
 */

/**
 * A map marker.
 * @typedef {object} Pin
 * @property {string} id
 * @property {string} label   '01', '02', … or 'H' for the hotel ('' in ALL mode)
 * @property {boolean} hq     the stay (hotel) marker
 * @property {LngLat} pos
 * @property {string} name
 * @property {string} short
 * @property {CatId} cat
 */

/** @typedef {RawStop & { uid: string, num?: string, hq?: boolean }} StopItem num: pin label, 'OFF' (off map) or 'NA' (no position) */
/** @typedef {RawMove & { uid: string, leg?: Leg }} MoveItem  leg: where it starts and ends (site/js/legs.js) */
/** @typedef {RawNote & { uid: string }} NoteItem */
/** @typedef {RawAlert & { uid: string }} AlertItem */
/** @typedef {StopItem|MoveItem|NoteItem|AlertItem} Item */

/**
 * legs: one per move item; gaps: changes of place without a move item (both site/js/legs.js).
 * @typedef {Omit<RawDay, 'items'> & { items: Item[], pins: Pin[], path: LngLat[], count: number, legs: Leg[], gaps: Gap[] }} Day
 */

/**
 * The trip as the page uses it. data.js builds it without changing the parsed JSON.
 * @typedef {Omit<Trip, 'places'|'days'> & {
 *   places: Record<string, Place>,
 *   days: Day[],
 *   cats: Record<string, Category>,
 *   allPins: Pin[],
 * }} Model
 */

/**
 * Result of loading the trip: fresh from the server (with the record's version, `updated`),
 * the copy saved on this device, or nothing. `raw` is the data as loaded.
 * @typedef {{ model: Model, raw: Trip, updated: string, from: 'network' }
 *   | { model: Model, raw: Trip, from: 'cache', savedAt: number, error: unknown }
 *   | { model: null, from: null, error: unknown }} LoadResult
 */

/* ------------------------------------------------------------ editor */

/**
 * The editor's log-in on this device.
 * @typedef {{ token: string, id: string, email: string, exp: number }} Session  exp: ms since the epoch
 */

/**
 * Where the phone is now (OwnTracks, read through PocketBase), or why that is not known.
 * age: seconds since the fix (server clock); stale: older than the OBS overlay's 330 s.
 * @typedef {{ fix: true, lat: number, lon: number, acc: number | null, age: number | null, stale: boolean, track: LngLat[] }
 *   | { fix: false, reason: string }} GpsFix
 */

/**
 * The current position the map shows and the planner starts from (site/js/gps.js here()):
 * src 'phone' is the browser's own geolocation (HTTPS only), 'owntracks' the GPS receiver's.
 * acc: metres (null: not known); age: seconds since the fix; stale: older than 330 s.
 * @typedef {{ ll: LngLat, src: 'phone' | 'owntracks', acc: number | null, age: number, stale: boolean }} Here
 */

/**
 * A place found by name for the planner (OpenStreetMap's Nominatim through PocketBase): its
 * name, a short line of where it is, its position.
 * @typedef {{ name: string, sub: string, ll: LngLat }} Found
 */

/**
 * The planner's answer (/api/trip/route): the route, or why there is none.
 * @typedef {{ ok: true, approx: boolean, a: LegPoint, b: LegPoint, fromSt: string | null, toSt: string | null, parts: RoutePart[] }
 *   | { ok: false, reason: string }} PlanAnswer
 */

/**
 * A kept version of the trip (trip_revisions), without its data.
 * @typedef {{ id: string, created: string, savedAt: string, note: string }} Revision
 * savedAt: when that version had been saved; created: when it was replaced
 */

/* ------------------------------------------------------------ routes */

/** @typedef {'BTS'|'MRT'|'ARL'} RailSys */
/**
 * A station (site/js/stations.js, generated by tools/build-rail.mjs).
 * @typedef {{ name: string, short?: string, sys: RailSys, lines: string[], ll: LngLat }} Station
 */
/** A line on the map; SRT's red lines are drawn only. @typedef {{ name: string, zh: string, sys: RailSys | 'SRT', color: string }} RailLine */

/**
 * Where a leg starts or ends: a place of the trip or a station.
 * @typedef {{ ll: LngLat, name: string, place?: string, st?: string }} LegPoint
 */

/**
 * One move item, resolved (site/js/legs.js). a / b: start and end, null when not known.
 * aBy / bBy: where they came from ('field': the item's from / to; 'before' / 'after': the
 * place before / after the item; 'station': the boarding / alighting station; 'move': where
 * the next move starts). spec: what gets routed (null: nothing to route, the map keeps the
 * arc); key: its routes record.
 * @typedef {object} Leg
 * @property {number} day
 * @property {number} idx
 * @property {Mode} m
 * @property {'foot'|'car'|'rail'|null} profile
 * @property {boolean} approx
 * @property {LegPoint|null} a
 * @property {LegPoint|null} b
 * @property {'field'|'before'|'station'|null} aBy
 * @property {'field'|'after'|'station'|'move'|null} bBy
 * @property {string} [fromSt]
 * @property {string} [toSt]
 * @property {string|null} spec
 * @property {string|null} key
 */

/**
 * A change of place without a move item in between (the map draws an arc).
 * @typedef {{ day: number, a: LegPoint, b: LegPoint }} Gap
 */

/**
 * One piece of a stored route. walk / car: from FOSSGIS OSRM (m metres, s seconds; straight:
 * OSRM found no path, so a straight line); rail: a ride on one line, n stations; x: a change
 * of line at station st.
 * @typedef {{ k: 'walk'|'car', m: number, s: number, c: LngLat[], straight?: true }
 *   | { k: 'rail', line: string, n: number, m: number, c: LngLat[] }
 *   | { k: 'x', st: string }} RoutePart
 */

/**
 * A routes record as the page reads it. status: ok (parts are there), none (the routing
 * service found no route) or error (it failed; tried again later).
 * @typedef {{ key: string, status: 'ok'|'none'|'error', parts: RoutePart[] }} Route
 */

/**
 * A map filter: one day's stops, or every place.
 * @typedef {number|'all'} DayFilter
 */

export {};
