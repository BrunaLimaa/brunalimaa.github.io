/**
 * shell.js — page chrome for every CS Glossary page, generated from topics.js.
 *
 *   <body data-page="home">                       (home)
 *   <body data-page="topic" data-topic="binary-search-tree">
 *   <script type="module">import { initShell } from '/cs/lib/shell.js'; initShell();</script>
 *
 * Fills these placeholders when present (each keeps its static no-JS fallback until then):
 *   #cs-header  header: drawer button, brand, search ("/" focuses it), "← Bruna's site"
 *   #cs-sidebar collapsible area/topic tree, current topic highlighted; a drawer < 900px
 *   #cs-breadcrumb, #cs-meta (reading time, reviewed date / draft banner), #cs-prevnext
 *   #cs-home    home page sections (areas, cards, recently added)
 * Also registers the custom elements (cs-lab, cs-cite, cs-term, cs-callout).
 *
 * Drafts: topics with status "draft" are listed only when the URL has ?drafts
 * (the flag is carried along on internal links).
 */
import { AREAS, TOPICS, areaById, topicById, visibleTopics } from '../topics.js';
import './components/cs-callout.js';
import './components/cs-cite.js';
import './components/cs-term.js';
import './components/cs-lab.js';

const DRAWER_MQ = '(max-width: 899.98px)';
const NEW_DAYS = 45;

export const draftsMode = () => new URLSearchParams(location.search).has('drafts');
const withDrafts = (href) => (draftsMode() && href.startsWith('/cs/') ? `${href}?drafts` : href);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Visible and not inside a closed <details> (Chrome keeps layout boxes there). */
const isShown = (el) => (el.checkVisibility ? el.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true }) : el.offsetParent !== null);
const isTyping = (t) => t instanceof HTMLElement && t.matches('input, textarea, select, [contenteditable=""], [contenteditable="true"]');

function areaStyle(area) {
  return area ? `--accent:${area.accent};--accent-ink-l:${area.ink};--accent-ink-d:${area.inkDark}` : '';
}

function daysSince(iso) {
  return (Date.now() - new Date(`${iso}T00:00:00Z`).getTime()) / 86400000;
}

function formatDate(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** "new" | "reviewed" | "draft" | "soon" */
export function badgeFor(t) {
  if (t.status === 'soon') return 'soon';
  if (t.status === 'draft') return 'draft';
  if (t.added && daysSince(t.added) <= NEW_DAYS) return 'new';
  return 'reviewed';
}
const BADGE_TEXT = { soon: 'coming soon', draft: 'draft', new: 'new', reviewed: 'reviewed' };
const badge = (t) => `<span class="badge badge--${badgeFor(t)}">${BADGE_TEXT[badgeFor(t)]}</span>`;
const doodle = (area, cls = '') => `<span class="doodle ${cls}" style="--icon:url('${area.icon}')" aria-hidden="true"></span>`;

/* ------------------------------------------------------------------ */
/* Header + search                                                     */
/* ------------------------------------------------------------------ */
function renderHeader(host) {
  host.innerHTML = `
    <div class="site-header__inner">
      <button class="icon-btn drawer-btn" type="button" aria-controls="cs-sidebar" aria-expanded="false">
        <span aria-hidden="true">☰</span><span class="sr-only">Topics menu</span>
      </button>
      <a class="brand" href="${withDrafts('/cs/')}"><span class="brand__mark" aria-hidden="true">◆</span> CS Glossary</a>
      <div class="search" role="search">
        <label class="sr-only" for="cs-search">Search topics</label>
        <input id="cs-search" class="search__input" type="search" autocomplete="off" spellcheck="false"
          placeholder="Search topics" role="combobox" aria-expanded="false" aria-controls="cs-search-list"
          aria-autocomplete="list" aria-describedby="cs-search-hint">
        <kbd class="search__kbd" aria-hidden="true">/</kbd>
        <span id="cs-search-hint" class="sr-only">Type to filter topics, use the arrow keys to choose and Enter to open. Press slash to jump here.</span>
        <ul id="cs-search-list" class="search__list" role="listbox" aria-label="Matching topics" hidden></ul>
      </div>
      <a class="back-link" href="/"><span aria-hidden="true">←</span> Bruna's site</a>
    </div>`;
  setupSearch(host.querySelector('.search'));
}

export function searchTopics(query, { drafts = false } = {}) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const pool = TOPICS.filter((t) => t.status !== 'draft' || drafts);
  const score = (t) => {
    const title = t.title.toLowerCase();
    const area = areaById(t.area)?.title.toLowerCase() || '';
    if (title.startsWith(q)) return 0;
    if (t.aliases.some((a) => a.toLowerCase().startsWith(q))) return 1;
    if (title.includes(q)) return 2;
    if (t.aliases.some((a) => a.toLowerCase().includes(q))) return 3;
    if (area.includes(q) || t.summary.toLowerCase().includes(q)) return 4;
    return -1;
  };
  return pool.map((t) => [score(t) + (t.status === 'soon' ? 0.5 : 0), t]).filter(([s]) => s >= 0)
    .sort((a, b) => a[0] - b[0] || a[1].title.localeCompare(b[1].title)).slice(0, 8).map(([, t]) => t);
}

function setupSearch(box) {
  const input = box.querySelector('input');
  const list = box.querySelector('ul');
  let items = [];
  let active = -1;

  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
  const setActive = (i) => {
    active = i;
    [...list.children].forEach((li, j) => li.setAttribute('aria-selected', String(j === i)));
    if (i >= 0 && list.children[i]) { input.setAttribute('aria-activedescendant', list.children[i].id); list.children[i].scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };
  const go = (t) => { if (t && t.status !== 'soon') location.href = withDrafts(t.path); };
  const update = () => {
    items = searchTopics(input.value, { drafts: draftsMode() });
    if (!input.value.trim()) { close(); return; }
    list.innerHTML = items.length ? items.map((t, i) => {
      const a = areaById(t.area);
      return `<li id="cs-opt-${i}" role="option" aria-selected="false" class="search__opt${t.status === 'soon' ? ' is-soon' : ''}" ${t.status === 'soon' ? 'aria-disabled="true"' : ''} style="${areaStyle(a)}">
        <span class="search__title">${esc(t.title)}</span><span class="search__meta">${esc(a.title)} · ${BADGE_TEXT[badgeFor(t)]}</span></li>`;
    }).join('') : '<li class="search__none" role="option" aria-disabled="true" aria-selected="false" id="cs-opt-none">No matching topics yet.</li>';
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    setActive(items.findIndex((t) => t.status !== 'soon'));
  };
  input.addEventListener('input', update);
  input.addEventListener('focus', () => { if (input.value.trim()) update(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) update();
      if (!items.length) return;
      const d = e.key === 'ArrowDown' ? 1 : -1;
      setActive((active + d + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(items[active]);
    } else if (e.key === 'Escape') {
      if (!list.hidden) { e.preventDefault(); e.stopPropagation(); close(); } else if (input.value) { input.value = ''; }
    }
  });
  list.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const li = e.target.closest('[role="option"]');
    if (!li || li.id === 'cs-opt-none') return;
    go(items[[...list.children].indexOf(li)]);
  });
  input.addEventListener('blur', () => setTimeout(close, 100));
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !isTyping(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); input.focus(); input.select(); }
  });
}

/* ------------------------------------------------------------------ */
/* Sidebar + drawer                                                    */
/* ------------------------------------------------------------------ */
function renderSidebar(host, currentId) {
  const drafts = draftsMode();
  host.innerHTML = `<nav class="sidebar__nav" aria-labelledby="sidebar-title">
    <div class="sidebar__head">
      <p class="sidebar__title" id="sidebar-title">Topics</p>
      <button class="icon-btn sidebar__close" type="button"><span aria-hidden="true">✕</span><span class="sr-only">Close topics menu</span></button>
    </div>
    <ul class="sidebar__areas">
      ${AREAS.map((a) => {
        const topics = TOPICS.filter((t) => t.area === a.id && (t.status !== 'draft' || drafts || t.id === currentId));
        const hasCurrent = topics.some((t) => t.id === currentId);
        return `<li class="sidebar__area" style="${areaStyle(a)}">
          <details ${hasCurrent || !currentId ? 'open' : ''}>
            <summary>${doodle(a, 'doodle--sm')}<span>${esc(a.title)}</span></summary>
            <ul class="sidebar__topics">
              ${topics.filter((t) => t.status !== 'soon').map((t) => `<li><a href="${withDrafts(t.path)}"${t.id === currentId ? ' aria-current="page"' : ''}>${esc(t.title)}${t.status === 'draft' ? ' <span class="sidebar__tag sidebar__tag--draft">draft</span>' : ''}</a></li>`).join('')}
              ${topics.some((t) => t.status === 'soon') ? `<li><a class="sidebar__soon" href="${withDrafts(`/cs/#area-${a.id}`)}">${topics.filter((t) => t.status === 'soon').length} coming soon</a></li>` : ''}
            </ul>
          </details>
        </li>`;
      }).join('')}
    </ul></nav>`;
}

function setupDrawer(sidebar, button) {
  const mq = matchMedia(DRAWER_MQ);
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  scrim.hidden = true;
  document.body.append(scrim);
  let open = false;

  const focusables = () => [...sidebar.querySelectorAll('a[href], button, summary')].filter(isShown);
  const apply = () => {
    const small = mq.matches;
    sidebar.classList.toggle('is-open', small && open);
    document.documentElement.classList.toggle('has-drawer', small && open);
    scrim.hidden = !(small && open);
    button.setAttribute('aria-expanded', String(small && open));
    if (small && !open) sidebar.setAttribute('inert', ''); else sidebar.removeAttribute('inert');
    if (small) { sidebar.setAttribute('role', 'dialog'); sidebar.setAttribute('aria-modal', String(open)); sidebar.setAttribute('aria-labelledby', 'sidebar-title'); }
    else { sidebar.removeAttribute('role'); sidebar.removeAttribute('aria-modal'); sidebar.removeAttribute('aria-labelledby'); }
  };
  const setOpen = (v, { restore = true } = {}) => {
    open = v;
    apply();
    if (v) (sidebar.querySelector('[aria-current="page"]') || focusables()[0])?.focus();
    else if (restore && mq.matches) button.focus();
  };
  button.addEventListener('click', () => setOpen(!open));
  sidebar.querySelector('.sidebar__close').addEventListener('click', () => setOpen(false));
  scrim.addEventListener('click', () => setOpen(false));
  sidebar.addEventListener('keydown', (e) => {
    if (!open || !mq.matches) return;
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    if (e.key === 'Tab') {
      const f = focusables();
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });
  mq.addEventListener('change', () => { open = false; apply(); });
  apply();
}

/* ------------------------------------------------------------------ */
/* Topic chrome                                                        */
/* ------------------------------------------------------------------ */
function renderBreadcrumb(host, topic) {
  const area = areaById(topic.area);
  host.innerHTML = `<ol>
    <li><a href="${withDrafts('/cs/')}">CS Glossary</a></li>
    <li><a href="${withDrafts(`/cs/#area-${area.id}`)}">${esc(area.title)}</a></li>
    <li><span aria-current="page">${esc(topic.title)}</span></li></ol>`;
}

function renderMeta(host, topic) {
  const article = document.querySelector('article');
  const words = article ? article.textContent.trim().split(/\s+/).length : 0;
  const mins = Math.max(1, Math.round(words / 200));
  const reviewed = topic.reviewed
    ? `<span>Last reviewed <time datetime="${topic.reviewed}">${formatDate(topic.reviewed)}</time></span>`
    : '';
  host.innerHTML = `${topic.status === 'draft' ? '<span class="badge badge--draft">Draft — pending review</span>' : badge(topic)}
    <span>~${mins} min read</span>${reviewed}`;
}

function renderPrevNext(host, topic) {
  const list = visibleTopics({ drafts: draftsMode() || topic.status === 'draft' });
  const i = list.findIndex((t) => t.id === topic.id);
  const prev = i > 0 ? list[i - 1] : null;
  const next = i >= 0 && i < list.length - 1 ? list[i + 1] : null;
  const upcoming = TOPICS.find((t) => t.area === topic.area && t.status === 'soon');
  host.innerHTML = `
    ${prev ? `<a class="pn pn--prev" href="${withDrafts(prev.path)}"><span class="pn__dir">← Previous</span><span class="pn__title">${esc(prev.title)}</span></a>` : '<span></span>'}
    ${next ? `<a class="pn pn--next" href="${withDrafts(next.path)}"><span class="pn__dir">Next →</span><span class="pn__title">${esc(next.title)}</span></a>`
      : upcoming ? `<div class="pn pn--next pn--soon"><span class="pn__dir">Next, coming soon</span><span class="pn__title">${esc(upcoming.title)}</span></div>` : ''}`;
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */
function card(t) {
  const a = areaById(t.area);
  const inner = `<span class="card__top">${doodle(a, 'doodle--sm')}${badge(t)}</span>
    <span class="card__title">${esc(t.title)}</span>
    <span class="card__summary">${esc(t.summary)}</span>`;
  if (t.status === 'soon') return `<li class="card is-soon" style="${areaStyle(a)}"><div class="card__body">${inner}<span class="sr-only"> (coming soon, not available yet)</span></div></li>`;
  return `<li class="card" style="${areaStyle(a)}"><a class="card__body" href="${withDrafts(t.path)}">${inner}</a></li>`;
}

export function renderHome(host) {
  const drafts = draftsMode();
  const live = visibleTopics({ drafts });
  const inReview = TOPICS.filter((t) => t.status === 'draft');
  const recent = [...live].filter((t) => t.added).sort((a, b) => b.added.localeCompare(a.added)).slice(0, 3);
  const soonCount = TOPICS.filter((t) => t.status === 'soon').length;

  const status = live.length === 0
    ? `<section class="notice" aria-labelledby="notice-title">
        <span class="notice__doodle" aria-hidden="true"></span>
        <div>
          <h2 id="notice-title">The first topic is in review</h2>
          <p>${inReview.length ? `<strong>${esc(inReview[0].title)}</strong> is drafted and being checked against its sources.` : 'The first topic is being written.'}
          Until it is published, every card below is a peek at what is coming: ${soonCount} topics across ${AREAS.length} areas.</p>
        </div>
      </section>`
    : `<section class="recent" aria-labelledby="recent-title">
        <h2 id="recent-title" class="section-title">Recently added</h2>
        <ul class="cards cards--recent">${recent.map(card).join('')}</ul>
      </section>`;

  host.innerHTML = `
    ${drafts ? '<p class="drafts-flag" role="note"><strong>Drafts mode.</strong> Unreviewed topics are visible. <a href="/cs/">Leave drafts mode</a></p>' : ''}
    ${status}
    <nav class="area-jump" aria-label="Areas"><ul>
      ${AREAS.map((a) => `<li style="${areaStyle(a)}"><a href="#area-${a.id}">${doodle(a, 'doodle--sm')}${esc(a.title)}</a></li>`).join('')}
    </ul></nav>
    ${AREAS.map((a) => {
      const topics = TOPICS.filter((t) => t.area === a.id && (t.status !== 'draft' || drafts));
      return `<section class="area" id="area-${a.id}" style="${areaStyle(a)}" aria-labelledby="area-${a.id}-title">
        <header class="area__head">${doodle(a, 'doodle--lg')}
          <div><h2 class="area__title" id="area-${a.id}-title">${esc(a.title)}</h2><p class="area__blurb">${esc(a.blurb)}</p></div>
        </header>
        <ul class="cards">${topics.map(card).join('')}</ul>
      </section>`;
    }).join('')}`;
}

/** Wide code blocks / tables that scroll sideways must be reachable by keyboard. */
function markScrollables() {
  for (const el of document.querySelectorAll('.prose pre, .table-wrap')) {
    if (el.scrollWidth > el.clientWidth + 1) {
      el.tabIndex = 0;
    } else if (el.tabIndex === 0) el.removeAttribute('tabindex');
  }
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */
export function initShell() {
  const body = document.body;
  const topic = body.dataset.topic ? topicById(body.dataset.topic) : null;
  if (body.dataset.topic && !topic) console.warn(`shell: topic "${body.dataset.topic}" is not in topics.js`);
  if (topic) {
    const area = areaById(topic.area);
    body.setAttribute('style', areaStyle(area));
    body.dataset.area = area.id;
  }
  const header = document.getElementById('cs-header');
  const sidebar = document.getElementById('cs-sidebar');
  if (header) renderHeader(header);
  if (sidebar) {
    renderSidebar(sidebar, topic?.id);
    const btn = header?.querySelector('.drawer-btn');
    if (btn) setupDrawer(sidebar, btn);
  } else header?.querySelector('.drawer-btn')?.remove();
  if (topic) {
    const bc = document.getElementById('cs-breadcrumb');
    const meta = document.getElementById('cs-meta');
    const pn = document.getElementById('cs-prevnext');
    if (bc) renderBreadcrumb(bc, topic);
    if (meta) renderMeta(meta, topic);
    if (pn) renderPrevNext(pn, topic);
  }
  const home = document.getElementById('cs-home');
  if (home) renderHome(home);
  markScrollables();
  addEventListener('resize', markScrollables);
  document.documentElement.classList.add('js');
}
