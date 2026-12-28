/**
 * agenda/drag.js — pointer-based drag & drop for quests (mouse, pen and touch).
 *  - Month chips ([data-drag="month"]) move to another day cell (.mcell / .tg__allday).
 *  - Time blocks ([data-drag="grid"]) move to another time (15-min snap) and/or day column (.tg__col).
 * Touch: press and hold ~350ms to pick a quest up (so normal swipes still scroll).
 * Esc cancels a drag. A click right after a drag is swallowed so it doesn't open the editor.
 */
import { snap } from './core.js';

const HOLD_MS = 350;

export function initDrag(root, { hourPx, onMoveDay, onMoveTime, onStart }) {
  let s = null; // drag session

  const reset = () => {
    if (!s) return;
    clearTimeout(s.timer);
    s.el.classList.remove('is-armed', 'is-dragging');
    s.ghost?.remove();
    document.querySelectorAll('.is-drop').forEach((n) => n.classList.remove('is-drop'));
    if (s.mode === 'grid' && s.dragging && s.cancelled) restoreGrid();
    document.body.classList.remove('is-dragging-quest');
    s = null;
  };
  function restoreGrid() {
    s.origParent.insertBefore(s.el, s.origNext);
    s.el.style.top = s.origTop; s.el.removeAttribute('data-preview');
    const t = s.el.querySelector('.ev__time'); if (t) t.textContent = s.origTime;
  }

  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || s) return;
    const open = e.target.closest('.ev__open');
    const el = open?.closest('[data-drag]');
    if (!el || !root.contains(el)) return;
    s = {
      el, mode: el.dataset.drag, id: el.dataset.id, date: el.dataset.date, pointerId: e.pointerId,
      x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch',
      armed: e.pointerType !== 'touch', dragging: false, cancelled: false,
    };
    if (s.touch) {
      s.timer = setTimeout(() => { if (s) { s.armed = true; el.classList.add('is-armed'); navigator.vibrate?.(15); } }, HOLD_MS);
    }
  });

  function begin() {
    s.dragging = true;
    onStart?.();
    document.body.classList.add('is-dragging-quest');
    const r = s.el.getBoundingClientRect();
    s.grabX = s.x0 - r.left; s.grabY = s.y0 - r.top;
    if (s.mode === 'month') {
      const g = s.el.cloneNode(true);
      g.classList.add('drag-ghost'); g.removeAttribute('data-drag');
      g.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
      g.setAttribute('aria-hidden', 'true');
      g.style.width = `${Math.max(r.width, 120)}px`;
      document.body.appendChild(g); s.ghost = g;
    } else {
      s.origParent = s.el.parentNode; s.origNext = s.el.nextSibling; s.origTop = s.el.style.top;
      s.start = +s.el.dataset.start; s.end = +s.el.dataset.end;
      s.origTime = s.el.querySelector('.ev__time')?.textContent || '';
    }
    s.el.classList.add('is-dragging');
  }

  function move() {
    const hit = document.elementFromPoint(s.x, s.y);
    if (s.mode === 'month') {
      s.ghost.style.transform = `translate(${s.x - s.grabX}px, ${s.y - s.grabY}px) rotate(-3deg)`;
      const cell = hit?.closest('.mcell, .tg__allday');
      document.querySelectorAll('.is-drop').forEach((n) => n !== cell && n.classList.remove('is-drop'));
      if (cell) cell.classList.add('is-drop');
      s.target = cell ? cell.dataset.date : null;
      autoScrollPage();
    } else {
      const col = hit?.closest('.tg__col') || s.el.parentNode;
      if (col !== s.el.parentNode && col.classList.contains('tg__col')) col.appendChild(s.el);
      const cr = s.el.parentNode.getBoundingClientRect();
      const dur = s.end - s.start;
      let start = snap(((s.y - s.grabY - cr.top) / hourPx) * 60, 15);
      start = Math.max(0, Math.min(1440 - Math.max(dur, 15), start));
      s.newStart = start; s.target = s.el.parentNode.dataset.date;
      s.el.style.top = `${(start / 60) * hourPx}px`;
      const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const t = s.el.querySelector('.ev__time'); if (t) t.textContent = `${fmt(start)}–${fmt(Math.min(start + dur, 1439))}`;
      autoScrollGrid();
    }
  }
  function autoScrollGrid() {
    const sc = s.el.closest('.tg__scroll'); if (!sc) return;
    const r = sc.getBoundingClientRect(); const edge = 36;
    if (s.y < r.top + edge + 60) sc.scrollTop -= 12; else if (s.y > r.bottom - edge) sc.scrollTop += 12;
  }
  function autoScrollPage() {
    if (s.y < 120) window.scrollBy(0, -10); else if (s.y > innerHeight - 40) window.scrollBy(0, 10);
  }

  window.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.pointerId) return;
    s.x = e.clientX; s.y = e.clientY;
    const dist = Math.hypot(s.x - s.x0, s.y - s.y0);
    if (!s.armed) { if (dist > 8) reset(); return; } // touch moved before hold: let it scroll
    if (!s.dragging) { if (dist < (s.touch ? 2 : 6)) return; begin(); }
    e.preventDefault();
    move();
  }, { passive: false });

  // Once a touch drag is armed, stop the page from scrolling.
  document.addEventListener('touchmove', (e) => { if (s && s.armed && s.touch) e.preventDefault(); }, { passive: false });
  root.addEventListener('contextmenu', (e) => { if (s && s.touch) e.preventDefault(); });

  window.addEventListener('pointerup', (e) => {
    if (!s || e.pointerId !== s.pointerId) return;
    if (!s.dragging) { reset(); return; }
    const sess = s;
    swallowClick();
    if (sess.mode === 'month') {
      reset();
      if (sess.target && sess.target !== sess.date) onMoveDay(sess.id, sess.date, sess.target);
    } else {
      const changed = sess.target && (sess.target !== sess.date || sess.newStart !== sess.start);
      if (!changed) { sess.cancelled = true; }
      reset();
      if (changed) onMoveTime(sess.id, sess.date, sess.target, sess.newStart);
    }
  });
  window.addEventListener('pointercancel', (e) => { if (s && e.pointerId === s.pointerId) { s.cancelled = true; reset(); } });
  window.addEventListener('keydown', (e) => { if (s && s.dragging && e.key === 'Escape') { e.preventDefault(); s.cancelled = true; reset(); } }, true);

  function swallowClick() {
    const h = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', h, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', h, { capture: true }), 50);
  }

  return { isDragging: () => !!(s && s.dragging), cancel: () => { if (s) { s.cancelled = true; reset(); } } };
}
