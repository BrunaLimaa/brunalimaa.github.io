/**
 * popover.js — one shared, accessible popover used by <cs-term> and <cs-cite>.
 * Shows on hover (mouse), focus (keyboard) and tap/click (pinned). Esc or an
 * outside click closes it. Positioned with plain math, flips above/below.
 */
let pop = null;
let owner = null;
let pinned = false;
let hideTimer = 0;

function ensure() {
  if (pop) return pop;
  pop = document.createElement('div');
  pop.id = 'cs-popover';
  pop.className = 'cs-popover';
  pop.setAttribute('role', 'tooltip');
  pop.hidden = true;
  document.body.append(pop);
  pop.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  pop.addEventListener('mouseleave', () => { if (!pinned) scheduleHide(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && owner && !pop.hidden) { const o = owner; hidePopover(); o.focus?.(); }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!owner || pop.hidden) return;
    if (owner.contains(e.target) || pop.contains(e.target)) return;
    hidePopover();
  });
  window.addEventListener('scroll', () => { if (owner && !pop.hidden) place(); }, { passive: true });
  window.addEventListener('resize', () => { if (owner && !pop.hidden) place(); });
  return pop;
}

function place() {
  const r = owner.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  pop.style.maxWidth = `${Math.min(340, vw - 24)}px`;
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  let left = r.left + r.width / 2 - pw / 2;
  left = Math.max(12, Math.min(left, vw - pw - 12));
  let top = r.bottom + 8;
  let below = true;
  if (top + ph > window.innerHeight - 8 && r.top - ph - 8 > 8) { top = r.top - ph - 8; below = false; }
  pop.style.left = `${left + window.scrollX}px`;
  pop.style.top = `${top + window.scrollY}px`;
  pop.dataset.side = below ? 'below' : 'above';
}

/** @param {HTMLElement} target  trigger element  @param {(el:HTMLElement)=>void} fill  writes the content */
export function showPopover(target, fill, { pin = false } = {}) {
  ensure();
  clearTimeout(hideTimer);
  if (owner && owner !== target) owner.removeAttribute('aria-describedby'), owner.setAttribute?.('aria-expanded', 'false');
  owner = target;
  pinned = pin || (pinned && owner === target);
  pop.replaceChildren();
  fill(pop);
  pop.hidden = false;
  target.setAttribute('aria-describedby', pop.id);
  if (target.hasAttribute('aria-expanded')) target.setAttribute('aria-expanded', 'true');
  place();
}

export function hidePopover() {
  if (!pop) return;
  clearTimeout(hideTimer);
  pop.hidden = true;
  pinned = false;
  if (owner) {
    owner.removeAttribute('aria-describedby');
    if (owner.hasAttribute('aria-expanded')) owner.setAttribute('aria-expanded', 'false');
  }
  owner = null;
}

export function scheduleHide(ms = 180) {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => { if (!pinned) hidePopover(); }, ms);
}

export const isOpenFor = (el) => !!pop && !pop.hidden && owner === el;
export const isPinned = () => pinned;

/** Wire hover/focus/click behaviour on a trigger. */
export function bindPopover(trigger, fill, { clickToggles = true } = {}) {
  trigger.addEventListener('mouseenter', () => { if (!isPinned()) showPopover(trigger, fill); });
  trigger.addEventListener('mouseleave', () => scheduleHide());
  trigger.addEventListener('focus', () => showPopover(trigger, fill));
  trigger.addEventListener('blur', () => { if (!isPinned()) scheduleHide(120); });
  if (clickToggles) {
    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      if (isOpenFor(trigger) && isPinned()) hidePopover(); else showPopover(trigger, fill, { pin: true });
    });
  }
}
