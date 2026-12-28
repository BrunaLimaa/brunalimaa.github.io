/**
 * agenda/core.js — pure, DOM-free logic for the agenda (testable with `node --test`).
 *
 *  - Local date keys ("YYYY-MM-DD") and times ("HH:MM") — never UTC, never toISOString for dates.
 *  - Recurrence expansion (none | daily | weekly | monthly, optional inclusive repeatUntil).
 *  - Side-by-side layout for overlapping timed events.
 *  - Validation / normalisation of events (used for localStorage loads and JSON imports).
 *  - iCalendar (.ics) serialisation (RFC 5545: CRLF, escaping, 75-octet folding, RRULE).
 */

export const CATEGORIES = [
  { id: 'work',     label: 'Work',     color: '#7FD1FF', deep: '#1F6FA8' },
  { id: 'study',    label: 'Study',    color: '#B79CFF', deep: '#6B4FD8' },
  { id: 'personal', label: 'Personal', color: '#FFA6D2', deep: '#C2185B' },
  { id: 'health',   label: 'Health',   color: '#7CF2C4', deep: '#0E7A55' },
  { id: 'fun',      label: 'Fun',      color: '#FFD84D', deep: '#9A6A00' },
];
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id);
export const REPEATS = ['none', 'daily', 'weekly', 'monthly'];
export const DATA_VERSION = 1;

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* ------------------------------------------------------------------ */
/* Dates (local, string keys)                                          */
/* ------------------------------------------------------------------ */
export const pad = (n) => String(n).padStart(2, '0');
const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Date -> "YYYY-MM-DD" using LOCAL calendar fields. */
export function toKey(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
/** "YYYY-MM-DD" -> Date at local noon (noon dodges DST-at-midnight gaps). */
export function parseKey(key) { const [, y, m, d] = KEY_RE.exec(key); return new Date(+y, +m - 1, +d, 12); }
export function isValidKey(key) {
  if (typeof key !== 'string') return false;
  const m = KEY_RE.exec(key); if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  return y >= 1900 && y <= 2999 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo - 1);
}
export const isValidTime = (t) => typeof t === 'string' && TIME_RE.test(t);
export const todayKey = (now = new Date()) => toKey(now);

/** Days in month (month 0-11). */
export function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }
export function addDays(key, n) { const d = parseKey(key); d.setDate(d.getDate() + n); return toKey(d); }
/** Whole days from a to b (b - a). */
export function diffDays(a, b) { return Math.round((parseKey(b) - parseKey(a)) / 86400000); }
/** Add months, clamping the day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1, 12);
  t.setDate(Math.min(d, daysInMonth(t.getFullYear(), t.getMonth())));
  return toKey(t);
}
export const weekday = (key) => parseKey(key).getDay();
export function startOfWeek(key, weekStart = 0) { return addDays(key, -((weekday(key) - weekStart + 7) % 7)); }
export const startOfMonth = (key) => `${key.slice(0, 7)}-01`;
export function endOfMonth(key) { const [y, m] = key.split('-').map(Number); return `${key.slice(0, 7)}-${pad(daysInMonth(y, m - 1))}`; }
/** 42 day keys (6 weeks) covering the month of `key`. */
export function monthGrid(key, weekStart = 0) {
  const first = startOfWeek(startOfMonth(key), weekStart);
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}
export function weekDays(key, weekStart = 0) { const s = startOfWeek(key, weekStart); return Array.from({ length: 7 }, (_, i) => addDays(s, i)); }
/** Every key from a to b inclusive. */
export function rangeKeys(a, b) { const out = []; for (let k = a; k <= b; k = addDays(k, 1)) out.push(k); return out; }

export function toMin(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
/** Minutes -> "HH:MM" (clamped to 00:00..23:59). */
export function fromMin(min) { const m = Math.max(0, Math.min(23 * 60 + 59, Math.round(min))); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; }
export const snap = (min, step = 15) => Math.round(min / step) * step;

/* human formatting (English, 24h) */
export function fmtLong(key) { const d = parseKey(key); return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; }
export function fmtShort(key) { const d = parseKey(key); return `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`; }
export function fmtMonth(key) { const d = parseKey(key); return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; }
export function fmtRange(a, b) {
  const da = parseKey(a), db = parseKey(b);
  const ma = MONTHS[da.getMonth()].slice(0, 3), mb = MONTHS[db.getMonth()].slice(0, 3);
  if (da.getFullYear() !== db.getFullYear()) return `${ma} ${da.getDate()}, ${da.getFullYear()} – ${mb} ${db.getDate()}, ${db.getFullYear()}`;
  if (da.getMonth() !== db.getMonth()) return `${ma} ${da.getDate()} – ${mb} ${db.getDate()}, ${db.getFullYear()}`;
  return `${ma} ${da.getDate()} – ${db.getDate()}, ${db.getFullYear()}`;
}

/* ------------------------------------------------------------------ */
/* Recurrence                                                          */
/* ------------------------------------------------------------------ */
/**
 * Date keys on which `ev` occurs within [from, to] (inclusive).
 * daily: every day; weekly: same weekday; monthly: same day-of-month (months without that day are skipped,
 * matching iCalendar RRULE:FREQ=MONTHLY semantics).
 */
export function occurrenceDates(ev, from, to) {
  const start = ev.date;
  let end = to;
  if (ev.repeat && ev.repeat !== 'none' && ev.repeatUntil && ev.repeatUntil < end) end = ev.repeatUntil;
  if (!ev.repeat || ev.repeat === 'none') return start >= from && start <= to ? [start] : [];
  if (end < start || end < from) return [];
  const out = [];
  if (ev.repeat === 'daily' || ev.repeat === 'weekly') {
    const step = ev.repeat === 'daily' ? 1 : 7;
    let k = start;
    if (from > start) { const skip = Math.ceil(diffDays(start, from) / step) * step; k = addDays(start, skip); }
    for (; k <= end; k = addDays(k, step)) out.push(k);
  } else if (ev.repeat === 'monthly') {
    const day = +start.slice(8, 10);
    let [y, m] = (from > start ? from : start).split('-').map(Number); m -= 1;
    for (let guard = 0; guard < 2400; guard++) {
      if (day <= daysInMonth(y, m)) {
        const k = `${y}-${pad(m + 1)}-${pad(day)}`;
        if (k > end) break;
        if (k >= start && k >= from) out.push(k);
      } else if (`${y}-${pad(m + 1)}-01` > end) break;
      m += 1; if (m > 11) { m = 0; y += 1; }
    }
  }
  return out;
}

export const occKey = (id, date) => `${id}@${date}`;
export const isDone = (ev, date) => !!(ev.completed && ev.completed[date]);

/**
 * Expand events into sorted occurrences within [from, to].
 * @returns {Array<{ev:object, id:string, date:string, key:string, done:boolean, startMin:number, endMin:number}>}
 */
export function expand(events, from, to, filter = () => true) {
  const out = [];
  for (const ev of events) {
    if (!filter(ev)) continue;
    for (const date of occurrenceDates(ev, from, to)) {
      out.push({
        ev, id: ev.id, date, key: occKey(ev.id, date), done: isDone(ev, date),
        startMin: ev.allDay ? 0 : toMin(ev.start), endMin: ev.allDay ? 1440 : toMin(ev.end),
      });
    }
  }
  return out.sort(compareOcc);
}
export function compareOcc(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.ev.allDay !== b.ev.allDay) return a.ev.allDay ? -1 : 1;
  if (a.startMin !== b.startMin) return a.startMin - b.startMin;
  if (a.endMin !== b.endMin) return b.endMin - a.endMin;
  return a.ev.title.localeCompare(b.ev.title);
}

/* ------------------------------------------------------------------ */
/* Overlap layout                                                      */
/* ------------------------------------------------------------------ */
/**
 * Assign columns to overlapping timed items (one day). Items need startMin/endMin.
 * Very short items are treated as at least `minDur` minutes long so they stay clickable.
 * @returns {Array<item & {col:number, cols:number}>} (new objects, input order not preserved)
 */
export function layoutDay(items, minDur = 30) {
  const sorted = items.map((it) => ({ ...it, _e: Math.max(it.endMin, it.startMin + minDur) }))
    .sort((a, b) => a.startMin - b.startMin || b._e - a._e);
  const out = [];
  let cluster = []; let colsEnd = []; let clusterEnd = -1;
  const flush = () => { cluster.forEach((it) => { it.cols = colsEnd.length; out.push(it); }); cluster = []; colsEnd = []; };
  for (const it of sorted) {
    if (cluster.length && it.startMin >= clusterEnd) { flush(); clusterEnd = -1; }
    let col = colsEnd.findIndex((e) => e <= it.startMin);
    if (col === -1) { col = colsEnd.length; colsEnd.push(it._e); } else colsEnd[col] = it._e;
    it.col = col; cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it._e);
  }
  flush();
  out.forEach((it) => delete it._e);
  return out;
}

/* ------------------------------------------------------------------ */
/* Stats                                                               */
/* ------------------------------------------------------------------ */
/** Set of date keys that have at least one completed occurrence (only real occurrences count). */
export function doneDays(events) {
  const set = new Set();
  for (const ev of events) {
    for (const d of Object.keys(ev.completed || {})) {
      if (!ev.completed[d]) continue;
      if (occurrenceDates(ev, d, d).length) set.add(d);
    }
  }
  return set;
}
/**
 * Consecutive days (ending today, or yesterday if today has nothing done yet) with >=1 completed quest.
 */
export function computeStreak(events, today) {
  const days = doneDays(events);
  let k = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(k) && n < 3660) { n += 1; k = addDays(k, -1); }
  return n;
}
/** {done, total} for occurrences within [from, to]. */
export function progress(events, from, to) {
  const occ = expand(events, from, to);
  return { done: occ.filter((o) => o.done).length, total: occ.length };
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */
export function uid() {
  const r = Math.random().toString(36).slice(2, 8);
  return `q${Date.now().toString(36)}${r}`;
}
const str = (v, max) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);

/**
 * Form/import validation. Returns {ok, errors:{field:message}}.
 */
export function validateEvent(ev) {
  const errors = {};
  if (!str(ev.title, 200)) errors.title = 'Give your quest a name.';
  if (!isValidKey(ev.date)) errors.date = 'Pick a valid date.';
  if (!ev.allDay) {
    if (!isValidTime(ev.start)) errors.start = 'Pick a start time.';
    if (!isValidTime(ev.end)) errors.end = 'Pick an end time.';
    else if (isValidTime(ev.start) && toMin(ev.end) <= toMin(ev.start)) errors.end = 'End time must be after the start time.';
  }
  if (ev.repeat && ev.repeat !== 'none' && ev.repeatUntil) {
    if (!isValidKey(ev.repeatUntil)) errors.repeatUntil = 'Pick a valid end date.';
    else if (isValidKey(ev.date) && ev.repeatUntil < ev.date) errors.repeatUntil = 'Repeat end must be on or after the start date.';
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

/**
 * Coerce untrusted data into a clean event, or null if unusable.
 */
export function normalizeEvent(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const title = str(raw.title, 120);
  if (!title || !isValidKey(raw.date)) return null;
  const allDay = raw.allDay === true;
  let start = isValidTime(raw.start) ? raw.start : '09:00';
  let end = isValidTime(raw.end) ? raw.end : '';
  if (!allDay) {
    if (!isValidTime(raw.start) || !end || toMin(end) <= toMin(start)) {
      if (!isValidTime(raw.start)) return null;
      end = fromMin(Math.min(toMin(start) + 60, 23 * 60 + 59));
      if (toMin(end) <= toMin(start)) return null;
    }
  } else if (!end || toMin(end) <= toMin(start)) { start = '09:00'; end = '10:00'; }
  const repeat = REPEATS.includes(raw.repeat) ? raw.repeat : 'none';
  const repeatUntil = repeat !== 'none' && isValidKey(raw.repeatUntil) && raw.repeatUntil >= raw.date ? raw.repeatUntil : '';
  const completed = {};
  if (raw.completed && typeof raw.completed === 'object' && !Array.isArray(raw.completed)) {
    for (const [k, v] of Object.entries(raw.completed)) if (v === true && isValidKey(k)) completed[k] = true;
  }
  const ev = {
    id: typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : uid(),
    title, date: raw.date, start, end, allDay,
    category: CATEGORY_IDS.includes(raw.category) ? raw.category : 'personal',
    location: str(raw.location, 160),
    notes: str(raw.notes, 2000),
    repeat, repeatUntil, completed,
  };
  if (raw.sample === true) ev.sample = true;
  return ev;
}

/**
 * Parse a stored/imported payload (object with events, or a bare array).
 * @returns {{events:object[], skipped:number, valid:boolean}} valid=false when the shape is unusable.
 */
export function parsePayload(data) {
  let list = null;
  if (Array.isArray(data)) list = data;
  else if (data && typeof data === 'object' && Array.isArray(data.events)) list = data.events;
  if (!list) return { events: [], skipped: 0, valid: false };
  const seen = new Set(); const events = []; let skipped = Math.max(0, list.length - 5000);
  for (const raw of list.slice(0, 5000)) {
    const ev = normalizeEvent(raw);
    if (!ev) { skipped += 1; continue; }
    if (seen.has(ev.id)) ev.id = uid();
    seen.add(ev.id); events.push(ev);
  }
  return { events, skipped, valid: true };
}

/**
 * Map an occurrence date of `ev` to the matching occurrence after shifting the series by n days.
 * Daily/weekly/one-off: plain n-day shift. Monthly: same occurrence index (months since start) on the
 * shifted start's day-of-month; returns null when that month has no such day (the mark is orphaned).
 */
export function shiftOccDate(ev, key, n) {
  if (!n) return key;
  if (ev.repeat !== 'monthly') return addDays(key, n);
  const [sy, sm] = ev.date.split('-').map(Number);
  const [ky, km] = key.split('-').map(Number);
  const idx = (ky - sy) * 12 + (km - sm);
  const ns = addDays(ev.date, n);
  const [ny, nm, nd] = ns.split('-').map(Number);
  let m = nm - 1 + idx; const y = ny + Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  if (nd > daysInMonth(y, m)) return null;
  const out = `${y}-${pad(m + 1)}-${pad(nd)}`;
  if (out < ns || (ev.repeatUntil && out > addDays(ev.repeatUntil, n))) return null;
  return out;
}

/**
 * Shift an event (series) by n days, keeping its completion marks aligned with occurrences.
 * Returns a new event; marks that no longer land on an occurrence are listed in `dropped` (old keys).
 */
export function shiftEvent(ev, n) {
  if (!n) return { ...ev, completed: { ...ev.completed } };
  const completed = {};
  const dropped = [];
  for (const k of Object.keys(ev.completed || {})) {
    const nk = shiftOccDate(ev, k, n);
    if (nk) completed[nk] = true; else dropped.push(k);
  }
  const out = { ...ev, date: addDays(ev.date, n), repeatUntil: ev.repeatUntil ? addDays(ev.repeatUntil, n) : '', completed };
  Object.defineProperty(out, 'dropped', { value: dropped, enumerable: false });
  return out;
}

/* ------------------------------------------------------------------ */
/* iCalendar                                                           */
/* ------------------------------------------------------------------ */
export function icsEscape(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
}
/** Fold a content line to <=75 octets (UTF-8), continuation lines start with a space. */
export function icsFold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = []; let cur = ''; let bytes = 0; let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > limit) { parts.push(cur); cur = ''; bytes = 0; limit = 74; }
    cur += ch; bytes += b;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}
const icsDate = (key) => key.replace(/-/g, '');
const icsDateTime = (key, t) => `${icsDate(key)}T${t.replace(':', '')}00`;
function icsStamp(now) {
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
}

/**
 * Serialise events to an iCalendar string (floating local times, CRLF line endings).
 * @param {object[]} events
 * @param {{now?:Date, domain?:string, name?:string}} [opts]
 */
export function toICS(events, { now = new Date(), domain = 'brunalimaa.github.io', name = 'Bruna Lima — Agenda' } = {}) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bruna Lima//Pixel Agenda 1.0//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icsEscape(name)}`];
  const stamp = icsStamp(now);
  for (const ev of events) {
    const cat = CATEGORIES.find((c) => c.id === ev.category);
    L.push('BEGIN:VEVENT', `UID:${ev.id}@${domain}`, `DTSTAMP:${stamp}`);
    if (ev.allDay) {
      L.push(`DTSTART;VALUE=DATE:${icsDate(ev.date)}`, `DTEND;VALUE=DATE:${icsDate(addDays(ev.date, 1))}`);
    } else {
      L.push(`DTSTART:${icsDateTime(ev.date, ev.start)}`, `DTEND:${icsDateTime(ev.date, ev.end)}`);
    }
    if (ev.repeat && ev.repeat !== 'none') {
      let rule = `RRULE:FREQ=${ev.repeat.toUpperCase()}`;
      if (ev.repeatUntil) rule += `;UNTIL=${ev.allDay ? icsDate(ev.repeatUntil) : `${icsDate(ev.repeatUntil)}T235959`}`;
      L.push(rule);
    }
    L.push(`SUMMARY:${icsEscape(ev.title)}`);
    if (ev.location) L.push(`LOCATION:${icsEscape(ev.location)}`);
    if (ev.notes) L.push(`DESCRIPTION:${icsEscape(ev.notes)}`);
    if (cat) L.push(`CATEGORIES:${icsEscape(cat.label)}`);
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(icsFold).join('\r\n') + '\r\n';
}

/** Accent/case-insensitive search match on title, location, notes and category label. */
export function fold(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
export function matchesQuery(ev, q) {
  const needle = fold(q).trim();
  if (!needle) return true;
  const cat = CATEGORIES.find((c) => c.id === ev.category);
  const hay = fold(`${ev.title} ${ev.location} ${ev.notes} ${cat ? cat.label : ''}`);
  return needle.split(/\s+/).every((w) => hay.includes(w));
}
