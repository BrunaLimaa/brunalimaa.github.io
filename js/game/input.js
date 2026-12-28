/**
 * input.js — keyboard + touch input for the mini-game.
 *
 * Keys are only read (and default-prevented) while the game is active AND focus is not
 * inside an interactive element (links, buttons, form fields, contenteditable), so page
 * scrolling and keyboard navigation keep working everywhere else. Escape is the exception:
 * it always pauses while playing, wherever focus is.
 */

const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', KeyZ: 'jump', KeyK: 'jump',
  // no crouch in this game, but Down/S are pressed out of habit — swallow them so the page doesn't scroll
  ArrowDown: 'down', KeyS: 'down',
};

const INTERACTIVE = 'a[href], button, input, select, textarea, summary, [contenteditable=""], [contenteditable="true"], [role="button"], [role="link"], [role="textbox"], [role="menuitem"], [role="tab"], dialog[open] *';

/** True when keyboard focus is somewhere that owns its own key handling. */
export function focusIsInteractive(allow) {
  const a = document.activeElement;
  if (!a || a === document.body || a === document.documentElement) return false;
  if (allow && allow(a)) return false;
  return a.matches(INTERACTIVE) || a.isContentEditable;
}

/**
 * @param {{isActive:()=>boolean, onPause:()=>void, onAnyKey?:()=>void, allowFocus?:(el:Element)=>boolean}} opts
 */
export function createInput(opts) {
  const held = { left: false, right: false, jump: false, down: false };
  const touch = { left: false, right: false, jump: false };
  let jumpEdge = false;

  const onDown = (e) => {
    if (!opts.isActive() || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    // Escape always pauses, even if focus wandered onto a page link/button mid-run
    if (e.code === 'Escape') { e.preventDefault(); opts.onPause(); return; }
    if (focusIsInteractive(opts.allowFocus)) return;
    if (e.code === 'KeyP') { e.preventDefault(); opts.onPause(); return; }
    const act = KEYMAP[e.code];
    if (!act) return;
    e.preventDefault();
    if (act === 'down') { held.down = true; return; }
    if (act === 'jump' && !held.jump && !e.repeat) jumpEdge = true;
    held[act] = true;
    opts.onAnyKey?.(act);
  };
  const onUp = (e) => { const act = KEYMAP[e.code]; if (act) held[act] = false; };
  const clear = () => { held.left = held.right = held.jump = held.down = false; touch.left = touch.right = touch.jump = false; };

  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', clear);

  /** Wire an on-screen button element to an action ('left' | 'right' | 'jump'). */
  function bindTouch(el, act) {
    const down = (e) => {
      if (!opts.isActive()) return;
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      if (act === 'jump' && !touch.jump) jumpEdge = true;
      touch[act] = true; el.classList.add('is-down');
      opts.onAnyKey?.(act);
    };
    const up = () => { touch[act] = false; el.classList.remove('is-down'); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  return {
    bindTouch,
    clear,
    /** Snapshot for this simulation step (consumes the jump edge). */
    read() {
      const s = {
        left: held.left || touch.left,
        right: held.right || touch.right,
        jumpHeld: held.jump || touch.jump,
        jumpPressed: jumpEdge,
      };
      jumpEdge = false;
      return s;
    },
    /** Inject input (used by automated tests). */
    _press(act, on) { if (act === 'jump' && on && !held.jump) jumpEdge = true; held[act] = on; },
    destroy() {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', clear);
    },
  };
}
