// Agenda page ("QUESTS" stage). Shared runtime lives in common.js; pure logic in ./agenda/core.js.
import {
  initCommon, addCoins, addXP, removeXP, awardOnce, playSound, toast, burst, openModal, closeModal, escapeHTML, bindBonusBlocks,
} from './common.js';
import {
  CATEGORIES, CATEGORY_IDS, todayKey, addDays, addMonths, diffDays, startOfWeek, weekDays, startOfMonth,
  fmtLong, fmtShort, fmtMonth, fmtRange, toMin, fromMin, isDone, occKey, occurrenceDates, validateEvent,
  normalizeEvent, parsePayload, shiftEvent, shiftOccDate, toICS, matchesQuery, computeStreak, progress, uid, DATA_VERSION,
} from './agenda/core.js';
import { load, save } from './agenda/store.js';
import {
  HOUR_PX, LIST_DAYS, renderMonth, renderWeek, renderDay, renderList, renderMini, renderStats, renderFilters, renderCatPicker,
} from './agenda/views.js';
import { initDrag } from './agenda/drag.js';

initCommon({ page: 'agenda', world: 'QUESTS' });

const REWARD = { coins: 10, xp: 20 };
const CREATE_XP = 10;
const CREATE_XP_DAILY_MAX = 5;
const DAILY_REWARD_CAP = 12; // completed quests that pay out per day

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const mqNarrow = window.matchMedia('(max-width: 560px)');
const mqSide = window.matchMedia('(max-width: 960px)');

/* ------------------------------------------------------------------ */
/* State                                                              */
/* ------------------------------------------------------------------ */
const loaded = load();
const data = loaded.data;
const ui = {
  view: data.prefs.view || (mqNarrow.matches ? 'list' : 'month'),
  cursor: todayKey(),
  mini: startOfMonth(todayKey()),
  query: '',
  today: todayKey(),
  editing: null,      // {id|null, date}
  returnFocus: null,  // data-fkey to restore after the modal closes
};
// drop stale rewards for quests that no longer exist (granted before today)
{
  const ids = new Set(data.events.map((e) => e.id));
  for (const [k, v] of Object.entries(data.rewards)) if (!ids.has(k.split('@')[0]) && v < ui.today) delete data.rewards[k];
}

const persist = () => save(data);
const getEvent = (id) => data.events.find((e) => e.id === id);
const hiddenCats = () => new Set(data.prefs.hiddenCats);
const visibleEvents = () => {
  const hidden = hiddenCats();
  return data.events.filter((e) => !hidden.has(e.category) && matchesQuery(e, ui.query));
};

const els = {
  view: $('#view'), title: $('#range-title'), live: $('#live'), mini: $('#mini-month'), miniTitle: $('#mini-title'),
  stats: $('#stats'), filters: $('#filters'), search: $('#search'), searchStatus: $('#search-status'),
  side: $('.agenda__side'), sideToggle: $('.side-toggle'), welcome: $('#welcome'),
  modal: $('#event-modal'), form: $('#event-form'), confirm: $('#confirm-modal'), importFile: $('#import-file'),
  weekMonday: $('#week-monday'),
};

/* ------------------------------------------------------------------ */
/* Announcements                                                      */
/* ------------------------------------------------------------------ */
let liveTimer;
function announce(msg) {
  clearTimeout(liveTimer);
  els.live.textContent = '';
  liveTimer = setTimeout(() => { els.live.textContent = msg; }, 60);
}

/* ------------------------------------------------------------------ */
/* Rendering                                                          */
/* ------------------------------------------------------------------ */
function rangeTitle() {
  const { view, cursor } = ui;
  if (view === 'month') return fmtMonth(cursor);
  if (view === 'week') { const d = weekDays(cursor, data.prefs.weekStart); return fmtRange(d[0], d[6]); }
  if (view === 'day') return fmtLong(cursor);
  return fmtRange(cursor, addDays(cursor, LIST_DAYS - 1));
}

function render({ focus } = {}) {
  const active = document.activeElement;
  const fkey = focus || (active && els.view.contains(active) ? active.dataset.fkey : null) || (active && els.mini.contains(active) ? active.dataset.fkey : null);
  const prevScroll = $('#tg-scroll')?.scrollTop;
  const prevView = els.view.dataset.view;
  ui.today = todayKey();
  const ctx = { events: visibleEvents(), cursor: ui.cursor, today: ui.today, weekStart: data.prefs.weekStart, now: new Date(), query: ui.query, mini: ui.mini };

  els.title.textContent = rangeTitle();
  $$('.views__btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === ui.view)));
  const renderers = { month: renderMonth, week: renderWeek, day: renderDay, list: renderList };
  els.view.innerHTML = renderers[ui.view](ctx);
  els.view.dataset.view = ui.view;
  els.view.className = `view view--${ui.view}`;

  const sc = $('#tg-scroll');
  if (sc) {
    if (prevView === ui.view && prevScroll != null) sc.scrollTop = prevScroll;
    else {
      sc.scrollTop = 6.5 * HOUR_PX; // ~07:00 at the top, with a little headroom
    }
  }
  renderSide(ctx);
  // re-wire bonus blocks rendered in empty states
  bindBonusBlocks(els.view);

  if (fkey) {
    const target = document.querySelector(`[data-fkey="${CSS.escape(fkey)}"]`);
    if (target) target.focus({ preventScroll: true });
  }
}

function renderSide(ctx = { events: visibleEvents(), cursor: ui.cursor, today: ui.today, weekStart: data.prefs.weekStart, mini: ui.mini }) {
  els.miniTitle.textContent = fmtMonth(ui.mini).toUpperCase();
  els.mini.innerHTML = renderMini({ ...ctx, events: visibleEvents() });
  const week = weekDays(ui.today, data.prefs.weekStart);
  const total = data.events.reduce((n, e) => n + Object.keys(e.completed).filter((k) => occurrenceDates(e, k, k).length).length, 0);
  els.stats.innerHTML = renderStats({
    todayP: progress(data.events, ui.today, ui.today),
    weekP: progress(data.events, week[0], week[6]),
    streak: computeStreak(data.events, ui.today),
    total,
  });
  const counts = Object.fromEntries(CATEGORY_IDS.map((c) => [c, data.events.filter((e) => e.category === c && matchesQuery(e, ui.query)).length]));
  // keep the focused filter checkbox focused across re-render
  const focusedCat = document.activeElement?.dataset?.cat;
  els.filters.innerHTML = renderFilters({ hidden: hiddenCats(), counts });
  if (focusedCat) $(`[data-cat="${focusedCat}"]`, els.filters)?.focus();
  els.welcome.hidden = data.prefs.welcomeDismissed || !data.events.some((e) => e.sample);
  els.weekMonday.checked = data.prefs.weekStart === 1;
}

/* ------------------------------------------------------------------ */
/* Navigation                                                         */
/* ------------------------------------------------------------------ */
function setCursor(key, { syncMini = true } = {}) {
  ui.cursor = key;
  if (syncMini) ui.mini = startOfMonth(key);
}
function setView(view, { announceIt = true, focusView = false } = {}) {
  if (!['month', 'week', 'day', 'list'].includes(view)) return;
  ui.view = view;
  data.prefs.view = view; persist();
  render();
  if (announceIt) announce(`${{ month: 'Month', week: 'Week', day: 'Day', list: 'Quest log' }[view]} view: ${rangeTitle()}`);
  if (focusView) focusCurrent();
  playSound('click');
}
function step(dir) {
  const { view, cursor } = ui;
  const next = view === 'month' ? addMonths(cursor, dir) : view === 'week' ? addDays(cursor, 7 * dir) : view === 'day' ? addDays(cursor, dir) : addDays(cursor, LIST_DAYS * dir);
  setCursor(next); render(); announce(rangeTitle());
  playSound('click');
}
function goToday() { setCursor(todayKey()); render(); announce(`Today: ${rangeTitle()}`); playSound('jump'); }
function focusCurrent() {
  const t = $(`[data-fkey="day:${ui.cursor}"]`) || $('#tg-scroll') || $('.ev__open', els.view);
  t?.focus({ preventScroll: true });
}

/* ------------------------------------------------------------------ */
/* Rewards (net-zero: un-completing gives them back)                   */
/* ------------------------------------------------------------------ */
function grantedToday() { const t = todayKey(); return Object.values(data.rewards).filter((v) => v === t).length; }

/**
 * Set done/undone for some occurrence dates of an event, paying out or reversing rewards in one go.
 * @returns {{changed:number, paid:number, capped:number, revoked:number}}
 */
function setDone(ev, dates, want, origin) {
  let changed = 0, paid = 0, capped = 0, revoked = 0;
  const today = todayKey();
  for (const d of dates) {
    if (isDone(ev, d) === want) continue;
    changed += 1;
    const k = occKey(ev.id, d);
    if (want) {
      ev.completed[d] = true;
      if (!data.rewards[k]) {
        if (grantedToday() < DAILY_REWARD_CAP) { data.rewards[k] = today; paid += 1; } else capped += 1;
      }
    } else {
      delete ev.completed[d];
      if (data.rewards[k]) { delete data.rewards[k]; revoked += 1; }
    }
  }
  persist();
  if (paid) {
    addCoins(REWARD.coins * paid, origin);
    addXP(REWARD.xp * paid, origin);
    burst(origin, { count: 18, spread: 110, shapes: ['square', 'star', 'heart'] });
  } else if (want && changed) playSound('powerup');
  if (revoked) {
    addCoins(-REWARD.coins * revoked, origin, { sound: false });
    removeXP(REWARD.xp * revoked, origin, { silent: true });
    playSound('bump');
  } else if (!want && changed) playSound('bump');
  if (capped) toast(`Daily reward cap reached (${DAILY_REWARD_CAP} quests). Marked as done — no extra coins today.`, { title: 'PHEW!', variant: 'info', icon: 'heart' });
  if (paid) {
    awardOnce('agenda.first-clear', { xp: 15, origin, title: 'FIRST CLEAR!', message: 'You completed your first quest. +15 XP bonus' });
    const streak = computeStreak(data.events, today);
    if (streak >= 3) awardOnce('agenda.streak-3', { xp: 25, coins: 10, title: 'STREAK x3!', message: '3 days in a row with a cleared quest!' });
    if (streak >= 7) awardOnce('agenda.streak-7', { xp: 50, coins: 25, title: 'STREAK x7!', message: 'A whole week of cleared quests. Legendary!' });
  }
  return { changed, paid, capped, revoked };
}

function toggleOccurrence(id, date, origin) {
  const ev = getEvent(id); if (!ev) return;
  const want = !isDone(ev, date);
  const r = setDone(ev, [date], want, origin);
  render();
  const reward = r.paid ? ` +${REWARD.coins} coins, +${REWARD.xp} XP.` : r.revoked ? ` -${REWARD.coins} coins, -${REWARD.xp} XP.` : '';
  announce(`${want ? 'Quest complete' : 'Quest marked not done'}: ${ev.title}, ${fmtShort(date)}.${reward}`);
}

/* ------------------------------------------------------------------ */
/* Moving quests (drag & drop)                                         */
/* ------------------------------------------------------------------ */
/** Move the reward ledger of a series along with shiftEvent(); orphaned marks are revoked. */
function shiftRewards(ev, n) {
  if (!n) return;
  const id = ev.id;
  const moved = {};
  let revoked = 0;
  for (const [k, v] of Object.entries(data.rewards)) {
    const at = k.lastIndexOf('@');
    if (k.slice(0, at) !== id) continue;
    delete data.rewards[k];
    const nk = shiftOccDate(ev, k.slice(at + 1), n);
    if (nk) moved[occKey(id, nk)] = v; else revoked += 1;
  }
  Object.assign(data.rewards, moved);
  if (revoked) {
    addCoins(-REWARD.coins * revoked, null, { sound: false });
    removeXP(REWARD.xp * revoked, null, { silent: true });
  }
}
function noteDropped(next) {
  const n = next.dropped ? next.dropped.length : 0;
  if (n) toast(`${n} completion mark${n === 1 ? '' : 's'} no longer matched a date in this monthly series and ${n === 1 ? 'was' : 'were'} cleared.`, { title: 'HEADS UP', variant: 'info', icon: 'heart' });
}
function replaceEvent(id, next) { const i = data.events.findIndex((e) => e.id === id); if (i >= 0) data.events[i] = next; }

function moveDay(id, fromDate, toDate) {
  const ev = getEvent(id); if (!ev) return;
  const n = diffDays(fromDate, toDate);
  const next = shiftEvent(ev, n);
  replaceEvent(id, next); shiftRewards(ev, n); noteDropped(next);
  persist();
  render({ focus: `ev:${occKey(id, toDate)}` });
  playSound('jump');
  announce(`Moved ${ev.title}${ev.repeat !== 'none' ? ' (whole series)' : ''} to ${fmtLong(toDate)}.`);
  if (ev.repeat !== 'none') toast('Repeating quest: the whole series moved.', { title: 'MOVED', icon: 'star' });
}
function moveTime(id, fromDate, toDate, startMin) {
  const ev = getEvent(id); if (!ev) return;
  const dur = toMin(ev.end) - toMin(ev.start);
  const n = diffDays(fromDate, toDate);
  const next = shiftEvent(ev, n);
  next.start = fromMin(startMin);
  next.end = fromMin(Math.min(startMin + dur, 1439));
  if (toMin(next.end) <= toMin(next.start)) next.end = fromMin(toMin(next.start) + 1);
  replaceEvent(id, next); shiftRewards(ev, n); noteDropped(next);
  persist();
  render({ focus: `ev:${occKey(id, toDate)}` });
  playSound('jump');
  announce(`Moved ${ev.title} to ${fmtLong(toDate)}, ${next.start} to ${next.end}.`);
}

initDrag(els.view, { hourPx: HOUR_PX, onMoveDay: moveDay, onMoveTime: moveTime, onStart: () => playSound('click') });

/* ------------------------------------------------------------------ */
/* Editor modal                                                       */
/* ------------------------------------------------------------------ */
const F = (name) => els.form.elements[name];
const fields = ['title', 'date', 'start', 'end', 'repeatUntil'];
const fieldIds = { title: 'ev-title', date: 'ev-date', start: 'ev-start', end: 'ev-end', repeatUntil: 'ev-until' };

function clearErrors() {
  fields.forEach((f) => { const i = $(`#${fieldIds[f]}`); i.removeAttribute('aria-invalid'); $(`#${fieldIds[f]}-err`).textContent = ''; });
  $('#m-errors').hidden = true;
}
function syncFormVisibility() {
  const allDay = $('#ev-allday').checked;
  $('#time-row').hidden = allDay;
  const rep = F('repeat').value !== 'none';
  $('#until-field').hidden = !rep;
  const editing = ui.editing && ui.editing.id;
  $('#ev-date-hint').hidden = !(rep && editing);
  $('#done-scope').hidden = !(rep && editing && getEvent(ui.editing.id)?.repeat !== 'none');
}

function nextHour() { const d = new Date(); return Math.min(23, d.getHours() + 1) * 60; }

/**
 * Open the editor. preset = {date, start?, end?, allDay?} for new quests, or {id, date} to edit an occurrence.
 */
function openEditor(preset = {}) {
  const existing = preset.id ? getEvent(preset.id) : null;
  ui.returnFocus = document.activeElement?.dataset?.fkey || (document.activeElement?.dataset?.action === 'new' ? 'new' : null);
  ui.editing = { id: existing?.id || null, date: preset.date || ui.cursor };
  clearErrors();
  $('#m-title').textContent = existing ? 'EDIT QUEST' : 'NEW QUEST';
  $('#m-save').textContent = existing ? 'SAVE QUEST' : 'START QUEST';
  $('#m-sample').hidden = !existing?.sample;
  $('.ev-modal__delete').hidden = !existing;
  const date = preset.date || ui.cursor;
  let start = preset.start ?? (date === todayKey() ? fromMin(nextHour()) : '09:00');
  if (toMin(start) >= 23 * 60) start = '22:00';
  const ev = existing || {
    title: '', date, start, end: preset.end || fromMin(Math.min(toMin(start) + 60, 1439)), allDay: !!preset.allDay,
    category: ui.lastCat || 'personal', location: '', notes: '', repeat: 'none', repeatUntil: '', completed: {},
  };
  F('title').value = ev.title;
  F('date').value = ev.date;
  F('start').value = ev.start;
  F('end').value = ev.end;
  $('#ev-allday').checked = ev.allDay;
  $('#cat-pick').innerHTML = renderCatPicker(ev.category);
  F('repeat').value = ev.repeat;
  F('repeatUntil').value = ev.repeatUntil || '';
  F('location').value = ev.location;
  F('notes').value = ev.notes;
  // completion section
  const occDate = ui.editing.date;
  $('#done-box').hidden = !existing;
  if (existing) {
    $('#ev-done').checked = isDone(existing, existing.repeat === 'none' ? existing.date : occDate);
    $('#scope-this').textContent = `This occurrence only (${fmtShort(occDate)})`;
    els.form.elements.scope.value = 'this';
  }
  syncFormVisibility();
  openModal(els.modal);
  setTimeout(() => F('title').focus(), 30);
}

function readForm() {
  return {
    title: F('title').value.trim(), date: F('date').value, start: F('start').value, end: F('end').value,
    allDay: $('#ev-allday').checked, category: (els.form.elements.category?.value) || 'personal',
    repeat: F('repeat').value, repeatUntil: F('repeat').value === 'none' ? '' : F('repeatUntil').value,
    location: F('location').value.trim(), notes: F('notes').value.trim(),
  };
}

function submitEditor(e) {
  e.preventDefault();
  clearErrors();
  const v = readForm();
  const { ok, errors } = validateEvent(v);
  if (!ok) {
    let first = null;
    for (const [f, msg] of Object.entries(errors)) {
      const i = $(`#${fieldIds[f]}`); if (!i) continue;
      i.setAttribute('aria-invalid', 'true'); $(`#${fieldIds[f]}-err`).textContent = msg;
      first = first || i;
    }
    const box = $('#m-errors'); box.hidden = false;
    box.textContent = `Oops! ${Object.values(errors).join(' ')}`;
    playSound('error');
    first?.focus();
    els.form.classList.remove('shake'); void els.form.offsetWidth; els.form.classList.add('shake');
    return;
  }
  const origin = $('#m-save');
  const { id, date: occDate } = ui.editing;
  ui.lastCat = v.category;
  if (id) {
    const old = getEvent(id); if (!old) return;
    const n = diffDays(old.date, v.date);
    const shifted = shiftEvent(old, n); shiftRewards(old, n); noteDropped(shifted);
    const next = normalizeEvent({ ...shifted, ...v, id, completed: shifted.completed, sample: old.sample });
    if (old.sample && (old.title !== v.title || old.notes !== v.notes)) delete next.sample; // it's yours now
    replaceEvent(id, next);
    // completion changes
    const want = $('#ev-done').checked;
    const scope = els.form.elements.scope.value;
    const target = next.repeat === 'none' ? [next.date] : scope === 'all'
      ? (want ? occurrenceDates(next, next.date, todayKey()) : Object.keys(next.completed))
      : occurrenceDates(next, addDays(occDate, n), addDays(occDate, n));
    const r = setDone(next, target, want, origin);
    persist();
    closeModal(els.modal);
    const focusDate = next.repeat === 'none' ? next.date : addDays(occDate, n);
    ui.returnFocus = `ev:${occKey(id, focusDate)}`;
    render();
    announce(`Saved ${next.title}.${r.changed ? (want ? ' Marked complete.' : ' Marked not done.') : ''}`);
    toast(`"${next.title}" updated.`, { title: 'SAVED!', variant: 'success', icon: 'heart' });
    if (!r.changed) playSound('click');
  } else {
    const ev = normalizeEvent({ ...v, id: uid(), completed: {} });
    data.events.push(ev);
    if (data.created.date !== todayKey()) data.created = { date: todayKey(), n: 0 };
    const giveXP = data.created.n < CREATE_XP_DAILY_MAX;
    data.created.n += 1;
    persist();
    closeModal(els.modal);
    // show the new quest
    if (ui.view !== 'list' || ev.date < ui.cursor) setCursor(ev.date);
    ui.returnFocus = `ev:${occKey(ev.id, ev.date)}`;
    render();
    playSound('powerup');
    if (giveXP) addXP(CREATE_XP, $(`[data-fkey="${CSS.escape(ui.returnFocus)}"]`) || origin);
    awardOnce('agenda.first-event', { xp: 20, title: 'FIRST QUEST!', message: 'You planned your very first quest. +20 XP' });
    announce(`Quest created: ${ev.title}, ${fmtLong(ev.date)}${ev.allDay ? ', all day' : `, ${ev.start} to ${ev.end}`}.${giveXP ? ` +${CREATE_XP} XP.` : ''}`);
    toast(`"${ev.title}" added to ${fmtShort(ev.date)}.`, { title: 'NEW QUEST!', variant: 'xp', icon: 'star' });
  }
}

async function deleteCurrent() {
  const { id } = ui.editing || {}; const ev = id && getEvent(id); if (!ev) return;
  const choice = await choose({
    title: 'DELETE QUEST?',
    message: `"${ev.title}"${ev.repeat !== 'none' ? ' and all of its repeats' : ''} will be removed from this browser. Coins you already earned stay yours.`,
    choices: [{ label: 'KEEP IT', value: null, variant: 'cream' }, { label: 'DELETE', value: 'delete', variant: 'danger' }],
  });
  if (choice !== 'delete') return;
  data.events = data.events.filter((e) => e.id !== id);
  persist();
  ui.returnFocus = null;
  closeModal(els.modal);
  render();
  playSound('bump');
  announce(`Deleted ${ev.title}.`);
  toast(`"${ev.title}" deleted.`, { title: 'POOF!', icon: 'heart' });
}

els.form.addEventListener('submit', submitEditor);
els.form.addEventListener('change', (e) => {
  if (e.target.id === 'ev-allday' || e.target.name === 'repeat') syncFormVisibility();
  if (e.target.name === 'category') playSound('click');
  if (e.target.matches('[aria-invalid="true"]')) e.target.removeAttribute('aria-invalid');
});
els.form.addEventListener('input', (e) => { if (e.target.getAttribute('aria-invalid') === 'true') { e.target.removeAttribute('aria-invalid'); const err = $(`#${e.target.id}-err`); if (err) err.textContent = ''; } });
// keep end after start when the start time changes (preserve duration)
let lastStart = null;
F('start').addEventListener('focus', () => { lastStart = F('start').value; });
F('start').addEventListener('change', () => {
  const s = F('start').value, en = F('end').value;
  if (!s || !lastStart || !en) { lastStart = s; return; }
  const dur = toMin(en) - toMin(lastStart);
  if (dur > 0) F('end').value = fromMin(Math.min(toMin(s) + dur, 1439));
  lastStart = s;
});

els.modal.addEventListener('close', () => {
  const key = ui.returnFocus;
  ui.editing = null;
  requestAnimationFrame(() => {
    const t = (key === 'new' && $('.new-quest')) || (key && document.querySelector(`[data-fkey="${CSS.escape(key)}"]`)) || $('.new-quest');
    t?.focus({ preventScroll: false });
  });
});

/** Explicit focus trap for dialogs (in addition to the native modal behaviour). */
function trapFocus(dialog) {
  dialog.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = $$('button:not([hidden]):not([disabled]), input:not([type="hidden"]):not([disabled]), select, textarea, [href], [tabindex]:not([tabindex="-1"])', dialog)
      .filter((n) => n.offsetParent !== null || n === document.activeElement);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}
trapFocus(els.modal); trapFocus(els.confirm);

/* ------------------------------------------------------------------ */
/* Confirm / choice dialog                                            */
/* ------------------------------------------------------------------ */
function choose({ title, message, choices }) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    $('#c-title').textContent = title;
    $('#c-msg').textContent = message;
    const box = $('#c-actions');
    box.innerHTML = choices.map((c, i) => `<button type="button" class="px-btn px-btn--${c.variant || 'rose'}" data-i="${i}">${escapeHTML(c.label)}</button>`).join('');
    let result = null;
    const onClick = (e) => { const b = e.target.closest('[data-i]'); if (!b) return; result = choices[+b.dataset.i].value; closeModal(els.confirm); };
    box.addEventListener('click', onClick);
    els.confirm.addEventListener('close', () => {
      box.removeEventListener('click', onClick);
      if (prev && document.contains(prev)) prev.focus();
      resolve(result);
    }, { once: true });
    openModal(els.confirm);
    // safest choice focused first
    box.querySelector('[data-i="0"]')?.focus();
  });
}

/* ------------------------------------------------------------------ */
/* Import / export                                                    */
/* ------------------------------------------------------------------ */
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function exportJSON() {
  const payload = { app: 'bruna-lima-agenda', version: DATA_VERSION, exportedAt: new Date().toISOString(), events: data.events };
  download(`agenda-${todayKey()}.json`, JSON.stringify(payload, null, 2), 'application/json');
  toast(`${data.events.length} quests exported.`, { title: 'SAVE FILE', variant: 'success', icon: 'star' });
  announce('Agenda exported as JSON.');
  awardOnce('agenda.first-backup', { xp: 5, title: 'BACKED UP!', message: 'Your quests are safe. +5 XP' });
}
function exportICS() {
  download(`agenda-${todayKey()}.ics`, toICS(data.events), 'text/calendar;charset=utf-8');
  toast('Calendar file ready — open it in Google Calendar, Outlook or Apple Calendar.', { title: '.ICS EXPORTED', variant: 'success', icon: 'star' });
  announce('Agenda exported as iCalendar file.');
}
async function importJSON(file) {
  if (!file) return;
  if (file.size > 3 * 1024 * 1024) { playSound('error'); toast('That file is too big for a quest log (max 3 MB).', { title: 'IMPORT FAILED', variant: 'error' }); return; }
  let parsed;
  try { parsed = JSON.parse(await file.text()); } catch { parsed = undefined; }
  const res = parsePayload(parsed);
  if (!res.valid || !res.events.length) {
    playSound('error');
    toast(res.valid ? 'No valid quests found in that file.' : 'That doesn\'t look like an agenda export (JSON).', { title: 'IMPORT FAILED', variant: 'error' });
    announce('Import failed.');
    return;
  }
  // Merge never overwrites: identical copies are skipped, same-id-but-different quests are added as new copies.
  const byId = new Map(data.events.map((e) => [e.id, e]));
  const sameQuest = (a, b) => JSON.stringify({ ...a, sample: !!a.sample }) === JSON.stringify({ ...b, sample: !!b.sample });
  let dupes = 0, copies = 0;
  for (const e of res.events) { const cur = byId.get(e.id); if (cur) { if (sameQuest(normalizeEvent(cur) || cur, e)) dupes += 1; else copies += 1; } }
  const fresh = res.events.length - dupes;
  const mergeNote = dupes || copies
    ? ` Merging keeps all your current quests${dupes ? `; ${dupes} already exist${dupes === 1 ? 's' : ''} and will be skipped` : ''}${copies ? `; ${copies} share${copies === 1 ? 's' : ''} an id with one of yours but differ${copies === 1 ? 's' : ''}, so ${copies === 1 ? 'it' : 'they'} will be added as ${copies === 1 ? 'a copy' : 'copies'}` : ''}.`
    : '';
  const choice = await choose({
    title: 'IMPORT QUESTS',
    message: `Found ${res.events.length} quest${res.events.length === 1 ? '' : 's'}${res.skipped ? ` (${res.skipped} invalid skipped)` : ''}. Add them to your current ${data.events.length}, or replace everything?${mergeNote}`,
    choices: [{ label: 'CANCEL', value: null, variant: 'cream' }, { label: 'REPLACE ALL', value: 'replace', variant: 'danger' }, { label: 'MERGE', value: 'merge', variant: 'mint' }],
  });
  if (!choice) return;
  let count = res.events.length;
  if (choice === 'replace') data.events = res.events;
  else {
    const added = [];
    for (const e of res.events) {
      const cur = byId.get(e.id);
      if (!cur) { byId.set(e.id, e); added.push(e); continue; }
      if (sameQuest(normalizeEvent(cur) || cur, e)) continue;
      const copy = { ...e, id: uid() };
      byId.set(copy.id, copy); added.push(copy);
    }
    data.events = [...data.events, ...added];
    count = fresh;
  }
  persist(); render();
  playSound('powerup');
  toast(`${count} quest${count === 1 ? '' : 's'} ${choice === 'replace' ? 'loaded' : 'merged'}.`, { title: 'IMPORTED!', variant: 'success', icon: 'star' });
  announce(`Imported ${count} quests.`);
}

/* ------------------------------------------------------------------ */
/* Events wiring                                                      */
/* ------------------------------------------------------------------ */
document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-action]');
  if (a) {
    const { action, date, id } = a.dataset;
    switch (action) {
      case 'today': return goToday();
      case 'prev': return step(-1);
      case 'next': return step(1);
      case 'new': return openEditor({ date: ui.cursor });
      case 'new-on': return openEditor({ date });
      case 'day': setCursor(date); return setView('day', { focusView: false });
      case 'open': return openEditor({ id, date });
      case 'toggle': return toggleOccurrence(id, date, a);
      case 'mini-prev': ui.mini = addMonths(ui.mini, -1); renderSide(); $('[data-action="mini-prev"]').focus(); return playSound('click');
      case 'mini-next': ui.mini = addMonths(ui.mini, 1); renderSide(); $('[data-action="mini-next"]').focus(); return playSound('click');
      case 'mini-pick': setCursor(date, { syncMini: false }); render({ focus: `mini:${date}` }); announce(`Selected ${fmtLong(date)}. ${rangeTitle()}`); return playSound('click');
      case 'toggle-side': {
        const open = !els.side.classList.contains('is-open');
        els.side.classList.toggle('is-open', open); els.sideToggle.setAttribute('aria-expanded', String(open));
        return playSound('click');
      }
      case 'dismiss-welcome': data.prefs.welcomeDismissed = true; persist(); renderSide(); $('.new-quest').focus(); return playSound('click');
      case 'remove-samples': {
        const n = data.events.filter((ev) => ev.sample).length;
        data.events = data.events.filter((ev) => !ev.sample); data.prefs.welcomeDismissed = true; persist(); render();
        $('.new-quest').focus(); announce(`Removed ${n} sample quests.`);
        toast('Sample quests removed. Your board is all yours!', { title: 'CLEAN SLATE', icon: 'star' });
        return playSound('bump');
      }
      case 'export-json': return exportJSON();
      case 'export-ics': return exportICS();
      case 'import-json': els.importFile.value = ''; return els.importFile.click();
      case 'erase-all': {
        const c = await choose({ title: 'ERASE ALL?', message: `This deletes all ${data.events.length} quests stored in this browser. Export a backup first if you might want them back.`, choices: [{ label: 'KEEP THEM', value: null, variant: 'cream' }, { label: 'ERASE', value: 'erase', variant: 'danger' }] });
        if (c !== 'erase') return;
        data.events = []; persist(); render(); announce('All quests erased.'); toast('Board wiped clean.', { title: 'ERASED', icon: 'heart' }); return playSound('bump');
      }
      case 'delete': return deleteCurrent();
      default: return;
    }
  }
  const vb = e.target.closest('.views__btn');
  if (vb) return setView(vb.dataset.view);

  // click on empty space to create
  if (!els.view.contains(e.target) || e.target.closest('button, a, .ev, input')) return;
  const cell = e.target.closest('.mcell');
  if (cell) {
    if (mqNarrow.matches) { setCursor(cell.dataset.date); return setView('day'); }
    return openEditor({ date: cell.dataset.date });
  }
  const allday = e.target.closest('.tg__allday');
  if (allday) return openEditor({ date: allday.dataset.date, allDay: true });
  const col = e.target.closest('.tg__col');
  if (col) {
    const r = col.getBoundingClientRect();
    const min = Math.max(0, Math.min(23 * 60, Math.floor(((e.clientY - r.top) / HOUR_PX) * 2) * 30));
    return openEditor({ date: col.dataset.date, start: fromMin(min), end: fromMin(Math.min(min + 60, 1439)) });
  }
});

els.importFile.addEventListener('change', () => importJSON(els.importFile.files[0]));

els.filters.addEventListener('change', (e) => {
  const cat = e.target.dataset.cat; if (!cat) return;
  const hidden = hiddenCats();
  if (e.target.checked) hidden.delete(cat); else hidden.add(cat);
  data.prefs.hiddenCats = [...hidden]; persist();
  render();
  const label = CATEGORIES.find((c) => c.id === cat).label;
  announce(`${label} quests ${e.target.checked ? 'shown' : 'hidden'}.`);
  playSound('click');
});

let searchTimer;
els.search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    ui.query = els.search.value;
    render();
    const n = data.events.filter((ev) => matchesQuery(ev, ui.query)).length;
    els.searchStatus.textContent = ui.query.trim() ? `${n} quest${n === 1 ? '' : 's'} match “${ui.query.trim()}”.` : '';
  }, 150);
});
els.search.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && els.search.value) { e.preventDefault(); els.search.value = ''; els.search.dispatchEvent(new Event('input')); }
});

els.weekMonday.addEventListener('change', () => { data.prefs.weekStart = els.weekMonday.checked ? 1 : 0; persist(); render(); playSound('click'); });

/* keyboard shortcuts */
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  if (document.querySelector('dialog[open]')) return;
  const t = e.target;
  if (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;

  // roving focus inside the month grid & mini month
  const dayBtn = t.closest('.mcell__num, .mini__day');
  if (dayBtn) {
    const deltas = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const d = dayBtn.dataset.date;
    let next = null;
    if (e.key in deltas) next = addDays(d, deltas[e.key]);
    else if (e.key === 'Home') next = startOfWeek(d, data.prefs.weekStart);
    else if (e.key === 'End') next = addDays(startOfWeek(d, data.prefs.weekStart), 6);
    else if (e.key === 'PageUp') next = addMonths(d, -1);
    else if (e.key === 'PageDown') next = addMonths(d, 1);
    if (next) {
      e.preventDefault();
      const inMini = dayBtn.classList.contains('mini__day');
      setCursor(next); render({ focus: `${inMini ? 'mini' : 'day'}:${next}` });
      announce(fmtLong(next));
      return;
    }
    if ((e.key === 'n' || e.key === 'N')) { e.preventDefault(); return openEditor({ date: d }); }
  }

  // Arrow keys belong to scrollable regions (time grid, overflowing lists) and native widgets when focused.
  const ownsArrows = t.closest('#tg-scroll, [role="region"][tabindex], [role="listbox"], [role="radiogroup"], [role="tablist"], [role="slider"]');
  switch (e.key) {
    case 'ArrowLeft': if (ownsArrows) return; e.preventDefault(); return step(-1);
    case 'ArrowRight': if (ownsArrows) return; e.preventDefault(); return step(1);
    case 't': case 'T': return goToday();
    case 'n': case 'N': e.preventDefault(); return openEditor({ date: ui.cursor });
    case 'm': case 'M': return setView('month', { focusView: true });
    case 'w': case 'W': return setView('week');
    case 'd': case 'D': return setView('day');
    case 'l': case 'L': return setView('list');
    case '/': e.preventDefault(); if (mqSide.matches) { els.side.classList.add('is-open'); els.sideToggle.setAttribute('aria-expanded', 'true'); } return els.search.focus();
    case '?': {
      if (mqSide.matches) { els.side.classList.add('is-open'); els.sideToggle.setAttribute('aria-expanded', 'true'); }
      const c = $('#controls'); c.open = true; c.scrollIntoView({ block: 'center' }); $('summary', c).focus();
      return;
    }
    default:
  }
});

/* now-line + midnight rollover */
setInterval(() => {
  const today = todayKey();
  if (today !== ui.today) { render(); return; }
  const line = $('.now-line');
  if (line) { const d = new Date(); line.style.top = `${((d.getHours() * 60 + d.getMinutes()) / 60) * HOUR_PX}px`; }
}, 30000);

// cross-tab: reload agenda data if another tab saved
window.addEventListener('storage', (e) => {
  if (e.key !== 'bl.agenda.v1') return;
  const fresh = load().data;
  Object.assign(data, fresh);
  render();
});

/* ------------------------------------------------------------------ */
/* Boot                                                               */
/* ------------------------------------------------------------------ */
render();
if (loaded.status === 'recovered') toast(`${loaded.skipped ? `${loaded.skipped} saved quest${loaded.skipped === 1 ? ' was' : 's were'} unreadable and skipped` : 'Saved agenda data was unreadable and was reset'}${loaded.backedUp ? ' (the original was kept in a backup).' : ' (a backup could not be written: storage is full).'}`, { title: 'SAVE DATA', variant: 'error', icon: 'heart', duration: 6000 });
if (loaded.status === 'new') announce('Welcome! Sample quests were added to get you started.');
