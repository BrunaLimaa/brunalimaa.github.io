/**
 * agenda/store.js — persistence for the agenda in localStorage["bl.agenda.v1"].
 * Shape: { version:1, events:[...], prefs:{...}, rewards:{ "<id>@<date>": "<granted-on YYYY-MM-DD>" }, created:{date,n} }
 * Robust to corrupted data: unreadable payloads are backed up to "bl.agenda.v1.backup" and replaced.
 */
import { storage } from '../common.js';
import { DATA_VERSION, parsePayload, todayKey, addDays, isValidKey, uid } from './core.js';

const KEY = 'agenda.v1';
const RAW_KEY = 'bl.agenda.v1';

export const DEFAULT_PREFS = { view: '', hiddenCats: [], welcomeDismissed: false, weekStart: 0 };

function readRaw() { try { return localStorage.getItem(RAW_KEY); } catch { return null; } }

/** Build first-run sample quests relative to today. */
export function sampleEvents(today = todayKey()) {
  const d = (n) => addDays(today, n);
  const note = 'Sample quest — edit me, complete me or delete me!';
  return [
    { id: uid(), sample: true, title: 'Morning stretch', date: d(-3), start: '07:30', end: '07:50', allDay: false, category: 'health', location: 'Living room', notes: `${note} Repeats every day for two weeks.`, repeat: 'daily', repeatUntil: d(10), completed: { [d(-2)]: true, [d(-1)]: true } },
    { id: uid(), sample: true, title: 'Algorithms study session', date: today, start: '14:00', end: '16:00', allDay: false, category: 'study', location: 'UFRGS library', notes: `${note} Weekly study block.`, repeat: 'weekly', repeatUntil: '', completed: {} },
    { id: uid(), sample: true, title: 'Review an open-source PR', date: today, start: '15:00', end: '16:00', allDay: false, category: 'work', location: 'GitHub', notes: `${note} Overlaps with the study block on purpose, to show side-by-side layout.`, repeat: 'none', repeatUntil: '', completed: {} },
    { id: uid(), sample: true, title: 'Lunch with friends', date: d(1), start: '12:30', end: '13:30', allDay: false, category: 'fun', location: 'Porto Alegre', notes: note, repeat: 'none', repeatUntil: '', completed: {} },
    { id: uid(), sample: true, title: 'Image segmentation paper club', date: d(3), start: '09:00', end: '10:00', allDay: true, category: 'study', location: '', notes: `${note} An all-day quest.`, repeat: 'none', repeatUntil: '', completed: {} },
    { id: uid(), sample: true, title: 'Call family', date: d(2), start: '19:00', end: '20:00', allDay: false, category: 'personal', location: '', notes: note, repeat: 'none', repeatUntil: '', completed: {} },
  ];
}

function cleanPrefs(p) {
  const out = { ...DEFAULT_PREFS };
  if (p && typeof p === 'object') {
    if (['month', 'week', 'day', 'list'].includes(p.view)) out.view = p.view;
    if (Array.isArray(p.hiddenCats)) out.hiddenCats = p.hiddenCats.filter((c) => typeof c === 'string').slice(0, 10);
    out.welcomeDismissed = p.welcomeDismissed === true;
    out.weekStart = p.weekStart === 1 ? 1 : 0;
  }
  return out;
}
function cleanRewards(r, today) {
  const out = {};
  if (r && typeof r === 'object' && !Array.isArray(r)) {
    for (const [k, v] of Object.entries(r)) if (typeof k === 'string' && k.length < 100 && isValidKey(v) && v <= today) out[k] = v;
  }
  return out;
}

/**
 * Load agenda data. Returns {data, status:'ok'|'new'|'recovered', skipped?, backedUp?}.
 * Whenever anything is dropped, the raw payload is first copied to "bl.agenda.v1.backup".
 */
export function load() {
  const raw = readRaw();
  const today = todayKey();
  if (raw === null) {
    const data = { version: DATA_VERSION, events: sampleEvents(today), prefs: { ...DEFAULT_PREFS }, rewards: {}, created: { date: today, n: 0 } };
    save(data);
    return { data, status: 'new' };
  }
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { parsed = null; }
  const res = parsePayload(parsed);
  if (!res.valid || !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    let backedUp = false;
    try { localStorage.setItem(`${RAW_KEY}.backup`, raw); backedUp = true; } catch { /* ignore */ }
    const data = { version: DATA_VERSION, events: [], prefs: { ...DEFAULT_PREFS, welcomeDismissed: true }, rewards: {}, created: { date: today, n: 0 } };
    save(data);
    return { data, status: 'recovered', skipped: 0, backedUp };
  }
  const created = parsed.created && parsed.created.date === today && Number.isFinite(parsed.created.n) ? { date: today, n: Math.max(0, parsed.created.n | 0) } : { date: today, n: 0 };
  const data = { version: DATA_VERSION, events: res.events, prefs: cleanPrefs(parsed.prefs), rewards: cleanRewards(parsed.rewards, today), created };
  if (res.skipped) {
    // Keep the untouched original so the dropped quests can still be recovered by hand.
    let backedUp = false;
    try { localStorage.setItem(`${RAW_KEY}.backup`, raw); backedUp = true; } catch { /* quota */ }
    return { data, status: 'recovered', skipped: res.skipped, backedUp };
  }
  return { data, status: 'ok' };
}

export function save(data) { storage.set(KEY, data); }
