/**
 * agenda/views.js — HTML renderers for month / week / day / quest-log views and sidebar widgets.
 * Pure string builders: every user-provided string goes through escapeHTML.
 */
import { escapeHTML as h } from '../common.js';
import {
  CATEGORIES, WEEKDAYS, MONTHS, monthGrid, weekDays, expand, layoutDay, addDays, parseKey, fmtLong, fmtShort,
  rangeKeys, fromMin, startOfMonth,
} from './core.js';

export const HOUR_PX = 48;
export const LIST_DAYS = 30;
export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

const ICON_PATHS = {
  work: 'M2 1h4v1H2zM2 2h1v1H2zM5 2h1v1H5zM0 3h8v4H0zM3 4h2v1H3z',
  study: 'M1 0h6v8H1zM3 2h3v1H3zM3 4h3v1H3z',
  personal: 'M1 1h2v1H1zM5 1h2v1H5zM0 2h8v2H0zM1 4h6v1H1zM2 5h4v1H2zM3 6h2v1H3z',
  health: 'M3 0h2v3h3v2H5v3H3V5H0V3h3z',
  fun: 'M3 0h2v2H3zM0 2h8v2H0zM1 4h6v1H1zM1 5h2v2H1zM5 5h2v2H5z',
};
export function catIcon(id, cls = 'cat-icon') {
  return `<svg class="${cls}" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" d="${ICON_PATHS[id] || ICON_PATHS.personal}"/></svg>`;
}
const catStyle = (id) => { const c = CAT[id] || CAT.personal; return `--cat:${c.color};--cat-deep:${c.deep}`; };

const REPEAT_TEXT = { daily: 'repeats every day', weekly: 'repeats every week', monthly: 'repeats every month' };
export const timeText = (ev) => (ev.allDay ? 'All day' : `${ev.start}–${ev.end}`);

/** Descriptive label for an occurrence (used for tooltips / tests). */
export function occLabel(o) {
  const ev = o.ev;
  return `${ev.title}, ${ev.allDay ? 'all day' : `${ev.start} to ${ev.end}`}${occExtra(o)}`;
}
/**
 * Screen-reader-only details appended inside an event button, so its accessible name
 * starts with the visible text (WCAG 2.5.3) and still describes the quest fully.
 */
export function occExtra(o, { time = false } = {}) {
  const ev = o.ev; const c = CAT[ev.category] || CAT.personal;
  const parts = [];
  if (time) parts.push(ev.allDay ? 'all day' : `${ev.start} to ${ev.end}`);
  parts.push(fmtLong(o.date), c.label);
  if (ev.location) parts.push(`at ${ev.location}`);
  if (ev.repeat !== 'none') parts.push(REPEAT_TEXT[ev.repeat]);
  if (o.done) parts.push('completed');
  if (ev.sample) parts.push('sample quest');
  return `, ${parts.join(', ')}. Edit quest`;
}
const srExtra = (o, opts) => `<span class="sr-only">${h(occExtra(o, opts))}</span>`;

function checkBtn(o, extra = '') {
  return `<button type="button" class="ev__check${extra}" role="checkbox" aria-checked="${o.done}" data-action="toggle" data-id="${h(o.id)}" data-date="${o.date}" data-fkey="chk:${h(o.key)}" aria-label="${o.done ? 'Completed' : 'Complete'}: ${h(o.ev.title)}, ${fmtShort(o.date)}"><span aria-hidden="true"></span></button>`;
}
const evClasses = (o) => `ev${o.done ? ' is-done' : ''}${o.ev.sample ? ' is-sample' : ''}`;

/* ------------------------------------------------------------------ */
/* Month                                                               */
/* ------------------------------------------------------------------ */
export function renderMonth(ctx) {
  const { events, cursor, today, weekStart } = ctx;
  const days = monthGrid(cursor, weekStart);
  const occ = expand(events, days[0], days[41]);
  const byDay = new Map(days.map((d) => [d, []]));
  occ.forEach((o) => byDay.get(o.date)?.push(o));
  const month = cursor.slice(0, 7);
  const dows = Array.from({ length: 7 }, (_, i) => WEEKDAYS[(i + weekStart) % 7]);
  let html = `<p class="sr-only" id="month-help">Use arrow keys to move between days. Enter opens the day, N adds a quest on the focused day.</p>
    <div class="month" role="grid" aria-labelledby="range-title" aria-readonly="true" aria-describedby="month-help">
    <div class="month__head" role="row">${dows.map((d) => `<div class="month__dow" role="columnheader"><abbr title="${d}">${d.slice(0, 3).toUpperCase()}</abbr></div>`).join('')}</div>`;
  for (let r = 0; r < 6; r++) {
    html += '<div class="month__row" role="row">';
    for (let c = 0; c < 7; c++) {
      const d = days[r * 7 + c];
      const list = byDay.get(d);
      const out = d.slice(0, 7) !== month;
      const isToday = d === today; const sel = d === cursor;
      const n = list.length;
      const shown = n > 3 ? list.slice(0, 2) : list;
      const more = n - shown.length;
      const label = `${fmtLong(d)}${isToday ? ', today' : ''}, ${n ? `${n} quest${n === 1 ? '' : 's'}` : 'no quests'}`;
      html += `<div class="mcell${out ? ' is-out' : ''}${isToday ? ' is-today' : ''}${sel ? ' is-selected' : ''}" role="gridcell" data-date="${d}" aria-selected="${sel}">
        <div class="mcell__top">
          <button type="button" class="mcell__num" data-action="day" data-date="${d}" data-fkey="day:${d}" tabindex="${sel ? 0 : -1}" aria-label="${h(label)}"${isToday ? ' aria-current="date"' : ''}>${+d.slice(8)}</button>
          ${isToday ? '<span class="mcell__today" aria-hidden="true">TODAY</span>' : ''}
        </div>
        <div class="mcell__events">${shown.map((o) => `
          <div class="${evClasses(o)} ev--chip" style="${catStyle(o.ev.category)}" data-drag="month" data-id="${h(o.id)}" data-date="${o.date}">
            <button type="button" class="ev__open" data-action="open" data-id="${h(o.id)}" data-date="${o.date}" data-fkey="ev:${h(o.key)}" title="${h(occLabel(o))}">
              ${o.ev.allDay ? '' : `<span class="ev__time">${o.ev.start}</span>`}<span class="ev__title">${h(o.ev.title)}</span>${srExtra(o, { time: true })}
            </button>
          </div>`).join('')}
          ${more > 0 ? `<button type="button" class="mcell__more" data-action="day" data-date="${d}" data-fkey="more:${d}" aria-label="${more} more quests on ${fmtLong(d)}. Open day view">+${more} MORE</button>` : ''}
        </div>
        <div class="mcell__dots" aria-hidden="true">${list.slice(0, 4).map((o) => `<i style="${catStyle(o.ev.category)}"${o.done ? ' class="is-done"' : ''}></i>`).join('')}${n > 4 ? '<b>+</b>' : ''}</div>
      </div>`;
    }
    html += '</div>';
  }
  return `${html}</div>`;
}

/* ------------------------------------------------------------------ */
/* Week / Day time grid                                                */
/* ------------------------------------------------------------------ */
export function renderTimeGrid(ctx, days) {
  const { events, today, now } = ctx;
  const occ = expand(events, days[0], days[days.length - 1]);
  const single = days.length === 1;
  const head = days.map((d) => {
    const dt = parseKey(d); const isToday = d === today;
    return `<div class="tg__dayhead${isToday ? ' is-today' : ''}">
      <button type="button" class="tg__daybtn" data-action="${single ? 'new-on' : 'day'}" data-date="${d}" data-fkey="dh:${d}"${isToday ? ' aria-current="date"' : ''}>
        <span class="tg__dow">${WEEKDAYS[dt.getDay()].slice(0, 3).toUpperCase()}</span> <span class="tg__dnum">${dt.getDate()}</span>
        ${single ? `<span class="tg__dmonth">${MONTHS[dt.getMonth()].toUpperCase()}</span> <span class="tg__plus">+ ADD</span><span class="sr-only"> a quest on ${fmtLong(d)}</span>` : `<span class="sr-only">, ${fmtLong(d)}${isToday ? ', today' : ''}. Open day view</span>`}
      </button></div>`;
  }).join('');
  const allday = days.map((d) => {
    const list = occ.filter((o) => o.date === d && o.ev.allDay);
    return `<div class="tg__allday" data-date="${d}">${list.map((o) => `
      <div class="${evClasses(o)} ev--chip" style="${catStyle(o.ev.category)}" data-drag="month" data-id="${h(o.id)}" data-date="${o.date}">
        ${checkBtn(o)}
        <button type="button" class="ev__open" data-action="open" data-id="${h(o.id)}" data-date="${o.date}" data-fkey="ev:${h(o.key)}" title="${h(occLabel(o))}"><span class="ev__title">${h(o.ev.title)}</span>${srExtra(o, { time: true })}</button>
      </div>`).join('')}</div>`;
  }).join('');
  const hours = Array.from({ length: 24 }, (_, i) => `<div class="tg__hour"><span>${String(i).padStart(2, '0')}:00</span></div>`).join('');
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const cols = days.map((d) => {
    const timed = layoutDay(occ.filter((o) => o.date === d && !o.ev.allDay));
    const blocks = timed.map((o) => {
      const top = (o.startMin / 60) * HOUR_PX;
      const height = Math.max(((o.endMin - o.startMin) / 60) * HOUR_PX, 26);
      const short = o.endMin - o.startMin < 45;
      return `<div class="${evClasses(o)} ev--block${short ? ' is-short' : ''}" style="${catStyle(o.ev.category)};top:${top}px;height:${height}px;--col:${o.col};--cols:${o.cols};--cm1:${Math.max(1, o.cols - 1)}"
          data-drag="grid" data-id="${h(o.id)}" data-date="${o.date}" data-start="${o.startMin}" data-end="${o.endMin}">
        <button type="button" class="ev__open" data-action="open" data-id="${h(o.id)}" data-date="${o.date}" data-fkey="ev:${h(o.key)}" title="${h(occLabel(o))}">
          <span class="ev__title">${catIcon(o.ev.category)}${h(o.ev.title)}</span>
          <span class="ev__time">${o.ev.start}–${o.ev.end}</span>
          ${o.ev.location && !short ? `<span class="ev__loc">${h(o.ev.location)}</span>` : ''}${srExtra(o)}
        </button>
        ${checkBtn(o)}
      </div>`;
    }).join('');
    const isToday = d === today;
    return `<div class="tg__col${isToday ? ' is-today' : ''}" data-date="${d}" role="group" aria-label="${h(fmtLong(d))}${timed.length ? `, ${timed.length} timed quest${timed.length === 1 ? '' : 's'}` : ', free'}">
      ${blocks}
      ${isToday ? `<div class="now-line" style="top:${(nowMin / 60) * HOUR_PX}px" aria-hidden="true"><i></i></div>` : ''}
    </div>`;
  }).join('');
  const empty = single && !occ.length ? `
    <div class="freeplay px-panel px-panel--mint">
      <button type="button" class="bonus-block bonus-block--star" data-bonus-block data-coins="3" data-block-id="agenda-freeplay" aria-label="Free-play star block" style="--size:48px"></button>
      <div><p class="freeplay__title">NO QUESTS ${days[0] === today ? 'TODAY' : 'THIS DAY'} — FREE PLAY!</p>
      <p>Click a time slot below (or press <kbd>N</kbd>) to add one.</p></div>
    </div>` : '';
  return `${empty}<div class="tg${single ? ' tg--day' : ''}" style="--days:${days.length};--hour:${HOUR_PX}px">
    <div class="tg__scroll" id="tg-scroll" tabindex="0" aria-label="Time grid, scrollable. Click an empty slot to add a quest">
      <div class="tg__inner">
        <div class="tg__head">
          <div class="tg__corner"></div>${head}
          <div class="tg__corner tg__corner--allday">ALL<br>DAY</div>${allday}
        </div>
        <div class="tg__body">
          <div class="tg__gutter" aria-hidden="true">${hours}</div>${cols}
        </div>
      </div>
    </div>
  </div>`;
}

export const renderWeek = (ctx) => renderTimeGrid(ctx, weekDays(ctx.cursor, ctx.weekStart));
export const renderDay = (ctx) => renderTimeGrid(ctx, [ctx.cursor]);

/* ------------------------------------------------------------------ */
/* Quest log (agenda list)                                             */
/* ------------------------------------------------------------------ */
export function renderList(ctx) {
  const { events, cursor, today } = ctx;
  const end = addDays(cursor, LIST_DAYS - 1);
  const occ = expand(events, cursor, end);
  if (!occ.length) {
    return `<div class="freeplay px-panel px-panel--mint">
      <button type="button" class="bonus-block bonus-block--star" data-bonus-block data-coins="3" data-block-id="agenda-freeplay" aria-label="Free-play star block" style="--size:48px"></button>
      <div><p class="freeplay__title">NO QUESTS IN THE NEXT ${LIST_DAYS} DAYS — FREE PLAY!</p>
      <p>${ctx.query ? 'Nothing matches your search. Try another word.' : 'Press NEW QUEST to plan your next adventure.'}</p></div>
    </div>`;
  }
  const groups = [];
  for (const o of occ) { const g = groups[groups.length - 1]; if (g && g.date === o.date) g.items.push(o); else groups.push({ date: o.date, items: [o] }); }
  return `<ol class="qlog" role="list">${groups.map((g) => {
    const done = g.items.filter((o) => o.done).length;
    const rel = g.date === today ? 'TODAY' : g.date === addDays(today, 1) ? 'TOMORROW' : '';
    return `<li class="qlog__day${g.date === today ? ' is-today' : ''}">
      <h3 class="qlog__date"><span>${fmtShort(g.date).toUpperCase()}</span>${rel ? `<span class="px-chip px-chip--rose">${rel}</span>` : ''}
        <span class="qlog__count">${done}/${g.items.length} CLEAR</span></h3>
      <ul class="qlog__items" role="list">${g.items.map((o) => `
        <li class="${evClasses(o)} qitem" style="${catStyle(o.ev.category)}" data-id="${h(o.id)}" data-date="${o.date}">
          ${checkBtn(o, ' ev__check--lg')}
          <button type="button" class="ev__open qitem__open" data-action="open" data-id="${h(o.id)}" data-date="${o.date}" data-fkey="ev:${h(o.key)}">
            <span class="qitem__time">${timeText(o.ev)}</span>
            <span class="qitem__main">
              <span class="qitem__title">${h(o.ev.title)}</span>
              <span class="qitem__meta">
                <span class="qitem__cat">${catIcon(o.ev.category)}${(CAT[o.ev.category] || CAT.personal).label}</span>
                ${o.ev.location ? `<span>@ ${h(o.ev.location)}</span>` : ''}
                ${o.ev.repeat !== 'none' ? `<span>↻ ${o.ev.repeat}</span>` : ''}
                ${o.ev.sample ? '<span class="qitem__sample">SAMPLE</span>' : ''}
              </span>
            </span>${srExtra(o)}
          </button>
        </li>`).join('')}
      </ul></li>`;
  }).join('')}</ol>`;
}

/* ------------------------------------------------------------------ */
/* Sidebar widgets                                                     */
/* ------------------------------------------------------------------ */
export function renderMini(ctx) {
  const { mini, cursor, today, weekStart, events } = ctx;
  const days = monthGrid(mini, weekStart);
  const busy = new Set(expand(events, days[0], days[41]).map((o) => o.date));
  const month = mini.slice(0, 7);
  const dows = Array.from({ length: 7 }, (_, i) => WEEKDAYS[(i + weekStart) % 7]);
  const focusKey = cursor.slice(0, 7) === month ? cursor : startOfMonth(mini);
  let html = `<table class="mini" aria-labelledby="mini-title"><thead><tr>${dows.map((d) => `<th scope="col"><abbr title="${d}">${d[0]}</abbr></th>`).join('')}</tr></thead><tbody>`;
  for (let r = 0; r < 6; r++) {
    html += '<tr>';
    for (let c = 0; c < 7; c++) {
      const d = days[r * 7 + c];
      const cls = ['mini__day', d.slice(0, 7) !== month && 'is-out', d === today && 'is-today', d === cursor && 'is-selected', busy.has(d) && 'has-events'].filter(Boolean).join(' ');
      html += `<td><button type="button" class="${cls}" data-action="mini-pick" data-date="${d}" data-fkey="mini:${d}" tabindex="${d === focusKey ? 0 : -1}"
        aria-label="${h(fmtLong(d))}${d === today ? ', today' : ''}${busy.has(d) ? ', has quests' : ''}${d === cursor ? ', selected' : ''}"${d === today ? ' aria-current="date"' : ''}>${+d.slice(8)}</button></td>`;
    }
    html += '</tr>';
  }
  return `${html}</tbody></table>`;
}

export function renderStats({ todayP, weekP, streak, total }) {
  const pct = todayP.total ? Math.round((todayP.done / todayP.total) * 100) : 0;
  return `
    <div class="stat stat--wide"><dt>TODAY</dt><dd><span class="stat__big">${todayP.done}/${todayP.total}</span>
      <span class="stat__bar" role="progressbar" aria-label="Quests cleared today" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></span></dd></div>
    <div class="stat"><dt>THIS WEEK</dt><dd><span class="stat__big">${weekP.done}/${weekP.total}</span></dd></div>
    <div class="stat"><dt>STREAK</dt><dd><span class="stat__big">${streak}</span> <span class="stat__unit">day${streak === 1 ? '' : 's'}</span></dd></div>
    <div class="stat stat--wide"><dt>ALL-TIME CLEARS</dt><dd><span class="stat__big">${total}</span> <i class="sprite sprite-star" aria-hidden="true"></i></dd></div>`;
}

export function renderFilters({ hidden, counts }) {
  return CATEGORIES.map((c) => `
    <li><label class="px-check filter" style="--cat:${c.color};--cat-deep:${c.deep}">
      <input type="checkbox" data-cat="${c.id}"${hidden.has(c.id) ? '' : ' checked'}>
      <span class="filter__icon">${catIcon(c.id)}</span><span class="filter__label">${c.label}</span><span class="filter__count" aria-label="${counts[c.id] || 0} quests">${counts[c.id] || 0}</span>
    </label></li>`).join('');
}

export function renderCatPicker(selected) {
  return CATEGORIES.map((c) => `
    <label class="cat-opt" style="--cat:${c.color};--cat-deep:${c.deep}">
      <input type="radio" name="category" value="${c.id}"${c.id === selected ? ' checked' : ''}>
      <span class="cat-opt__box">${catIcon(c.id)}${c.label.toUpperCase()}</span>
    </label>`).join('');
}

export { rangeKeys, fromMin };
