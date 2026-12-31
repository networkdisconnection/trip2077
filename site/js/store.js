// localStorage can throw or be missing (private mode, blocked storage, full quota). Every value
// is also kept in memory, so the page keeps working for this visit when storage fails.

export const K = {
  todo: 'trip2077.todo.v1',
  day: 'trip2077.day',
  d3: 'trip2077.3d',
  trip: 'trip2077.trip.v1', // last trip data loaded from the server (shown when it cannot be reached)
  auth: 'trip2077.auth.v1', // editor log-in (token and expiry)
  edit: 'trip2077.edit', // sessionStorage: where the editor was before a save reloaded the page
  acct: 'trip2077.acct', // sessionStorage: a log-in or log-out reloaded the page; go back to the account controls (a flag only)
  gone: 'trip2077.gone', // sessionStorage: PocketBase refused the log-in (401) and the page loaded again as a visitor; LOGIN says so (a flag only)
  fold: 'trip2077.fold.v1', // timeline items folded or unfolded by hand, per day
};

/** @type {Map<string, unknown>} */
const memory = new Map();

/** Whether this browser lets the page store anything at all. */
export const storageOK = (() => {
  try {
    const k = 'trip2077.probe';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
})();

export const store = {
  /**
   * Stored value when it passes `valid`; otherwise this visit's value; otherwise `d`.
   * @template T
   * @param {string} k
   * @param {T} d
   * @param {(v: unknown) => v is T} valid
   * @returns {T}
   */
  get(k, d, valid) {
    try {
      const raw = localStorage.getItem(k);
      if (raw !== null) {
        const v = JSON.parse(raw);
        if (valid(v)) return v;
      }
    } catch { /* blocked storage or corrupt JSON */ }
    const m = memory.get(k);
    return valid(m) ? m : d;
  },
  /**
   * @param {string} k
   * @param {unknown} v
   * @returns {boolean} whether it reached localStorage
   */
  set(k, v) {
    memory.set(k, v);
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  },
  /** @param {string} k */
  remove(k) {
    memory.delete(k);
    try { localStorage.removeItem(k); } catch { /* blocked storage */ }
  },
};

/**
 * @param {unknown} v
 * @returns {v is boolean}
 */
export function isBool(v) { return typeof v === 'boolean'; }

/**
 * @param {unknown} v
 * @returns {v is number}
 */
export function isInt(v) { return Number.isInteger(v); }

/**
 * Checklist state: { id: true } for every ticked item.
 * @param {unknown} v
 * @returns {v is Record<string, boolean>}
 */
export function isFlags(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every((x) => x === true);
}

/**
 * Timeline folding chosen by hand: { day: { item key: 'c' (folded) | 'e' (unfolded) } }.
 * @param {unknown} v
 * @returns {v is Record<string, Record<string, 'c' | 'e'>>}
 */
export function isFoldMap(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    && Object.values(v).every((d) => typeof d === 'object' && d !== null && !Array.isArray(d) && Object.values(d).every((x) => x === 'c' || x === 'e'));
}
