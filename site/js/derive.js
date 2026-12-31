// Fields of the trip data that follow from other fields. The editor never asks for them:
// derive() fills them in before every save, and check.js verifies them. No DOM or Node APIs,
// so the same code runs in the browser, in tools/ and inside PocketBase (pb_hooks bundle).

/** @typedef {import('./types.js').Trip} Trip */
/** @typedef {import('./types.js').Dow} Dow */
/** @typedef {import('./types.js').AirportEnd} AirportEnd */

/** @type {Dow[]} */
const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

/** UTC offset of the airports a flight card may use (flight times are local). */
/** @type {Record<string, string>} */
export const AIRPORT_TZ = { TPE: '+08:00', TSA: '+08:00', KHH: '+08:00', BKK: '+07:00', DMK: '+07:00', UTP: '+07:00' };

/**
 * Weekday of a calendar date.
 * @param {string} iso  YYYY-MM-DD
 * @returns {Dow}
 */
export function dowOf(iso) {
  return DOW[new Date(`${iso}T00:00:00Z`).getUTCDay()];
}

/**
 * Days from one calendar date to another.
 * @param {string} a  YYYY-MM-DD
 * @param {string} b  YYYY-MM-DD
 */
export function dayDiff(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/**
 * '2030.01.15' → '2030-01-15'
 * @param {string} date
 */
export const flightDay = (date) => date.replaceAll('.', '-');

/**
 * Local departure or arrival time of a flight card as ISO 8601 with the airport's offset,
 * or null when the airport's time zone is unknown.
 * @param {string} date    the card's date (YYYY.MM.DD)
 * @param {AirportEnd} end
 */
export function flightTime(date, end) {
  const tz = AIRPORT_TZ[end.code];
  if (!tz) return null;
  let day = flightDay(date);
  if (end.plus === '+1') day = new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  return `${day}T${end.time}:00${tz}`;
}

/**
 * @param {[string, string, number][]} rows
 */
export const rowsTotal = (rows) => rows.reduce((s, r) => s + r[2], 0);

/**
 * A copy of `data` with every derived field recomputed: day numbers and weekdays, the trip's
 * dates and length, flight weekdays, departure / return times in meta (from the flight
 * cards), each day's budget total and the budget summary. Key order is kept.
 * @param {Trip} data
 * @returns {Trip}
 */
export function derive(data) {
  /** @type {Trip} */
  const d = JSON.parse(JSON.stringify(data));
  const { meta, days, flights } = d;
  days.forEach((day, i) => {
    day.n = i + 1;
    day.dow = dowOf(day.date);
    if (day.budget) day.budget.total = rowsTotal(day.budget.rows);
  });
  meta.start = days[0].date;
  meta.end = days[days.length - 1].date;
  meta.days = days.length;
  meta.nights = days.length - 1;
  for (const f of flights) f.dow = dowOf(flightDay(f.date));
  const out = flights.find((f) => f.dir === 'out');
  const ret = flights.find((f) => f.dir === 'ret');
  if (out) meta.depart = flightTime(out.date, out.from) ?? meta.depart;
  if (ret) {
    meta.returnDepart = flightTime(ret.date, ret.from) ?? meta.returnDepart;
    meta.returnArrive = flightTime(ret.date, ret.to) ?? meta.returnArrive;
  }
  const b = meta.budget;
  b.localThb = days.reduce((s, day) => s + (day.budget?.total ?? 0), 0);
  b.localTwd = Math.round(b.localThb * b.rate);
  b.totalTwd = b.prepaidTwd + b.localTwd;
  b.leftTwd = b.twd - b.totalTwd;
  return d;
}
