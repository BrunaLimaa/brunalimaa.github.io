/**
 * <cs-lab> — the interactive "window" frame shared by every lab.
 *
 *   <cs-lab id="bst-lab" label="Binary search tree lab" src="/cs/data-structures/binary-search-tree/lab.js">
 *     <p>Fallback text shown without JavaScript.</p>
 *   </cs-lab>
 *
 * The element builds: title bar (text view + fullscreen toggles), canvas, text view,
 * caption ("Step 3/7 · …"), step player |◀ ◀ ▶/❚❚ ▶| + speed, a controls slot,
 * stats, a step log and an aria-live region. Then it dynamically imports `src` and
 * calls its `mount(lab)` export; a failing lab only breaks itself.
 *
 * API for lab modules:
 *   lab.canvas / lab.textView / lab.controls / lab.stats   containers to fill
 *   lab.onFrame = (frame, {index, length, direction}) => void
 *   lab.load(trace, { autoplay })      play a trace of {message, ...} snapshots
 *   lab.say(message)                   caption without a trace (errors, hints)
 *   lab.tweenMs()                      animation length for the current speed (0 if reduced motion)
 *   lab.reducedMotion                  boolean
 *   lab.id                             used by labs for their URL hash key
 * Shortcuts (only while focus is inside the lab and not typing):
 *   Space play/pause · ←/→ step · Home/End first/last · F fullscreen
 */
import { Stepper } from '../engine/stepper.js';

const SPEEDS = [1700, 1150, 800, 500, 280];
const SPEED_NAMES = ['very slow', 'slow', 'normal', 'fast', 'very fast'];
let uid = 0;

const svg = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="${d}" fill="currentColor"/></svg>`;
const ICONS = {
  first: svg('M5 5h2.5v14H5zM19 5v14l-6-7zM13 5v14l-6-7z'),
  prev: svg('M16.5 5h2.5v14h-2.5zM15 5v14L6 12z'),
  play: svg('M7 4.5v15L19.5 12z'),
  pause: svg('M6.5 5h4v14h-4zM13.5 5h4v14h-4z'),
  replay: svg('M12 5a7 7 0 1 1-6.6 9.3l2.3-.8A4.6 4.6 0 1 0 12 7.4V10L7.5 6.2 12 2.4z'),
  next: svg('M5 5h2.5v14H5zM9 5v14l9-7z'),
  last: svg('M16.5 5H19v14h-2.5zM5 5v14l6-7zM11 5v14l6-7z'),
};

const h = (tag, props = {}, ...children) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...children);
  return e;
};

/** Visible and not inside a closed <details> (Chrome keeps layout boxes there). */
const isShown = (el) => (el.checkVisibility ? el.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true }) : el.offsetParent !== null);
const isTyping = (t) => t instanceof HTMLElement && (t.matches('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));

class CsLab extends HTMLElement {
  connectedCallback() {
    if (this.dataset.ready) return;
    this.dataset.ready = '1';
    const n = ++uid;
    const label = this.getAttribute('label') || 'Interactive lab';
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', (e) => { this.reducedMotion = e.matches; });

    const fallback = [...this.childNodes];
    const titleId = `lab-title-${n}`;
    const hintId = `lab-hint-${n}`;

    this.btnText = h('button', { type: 'button', class: 'lab__tool', 'aria-pressed': 'false', onclick: () => this.toggleTextView() },
      h('span', { 'aria-hidden': 'true', class: 'lab__tool-icon', text: '☰' }), h('span', { class: 'lab__tool-label', text: 'Text view' }));
    this.btnFs = h('button', { type: 'button', class: 'lab__tool', 'aria-pressed': 'false', onclick: () => this.toggleFullscreen() },
      h('span', { 'aria-hidden': 'true', class: 'lab__tool-icon lab__fs-icon', text: '⤢' }), h('span', { class: 'lab__tool-label lab__fs-label', text: 'Fullscreen' }));

    this.canvas = h('div', { class: 'lab__canvas' });
    this.textView = h('div', { class: 'lab__textview', hidden: true });
    this.stage = h('div', { class: 'lab__stage', tabindex: '0', role: 'group', 'aria-label': `${label}: visualisation`, 'aria-describedby': hintId }, this.canvas, this.textView);

    this.stepEl = h('span', { class: 'lab__step', text: 'Ready' });
    this.msgEl = h('span', { class: 'lab__msg', text: 'Loading the lab…' });
    this.caption = h('p', { class: 'lab__caption' }, this.stepEl, this.msgEl);

    const pbtn = (cls, icon, name, fn) => {
      const b = h('button', { type: 'button', class: `lab__pbtn ${cls}`, 'aria-label': name, title: name, onclick: fn });
      b.innerHTML = ICONS[icon];
      return b;
    };
    this.bFirst = pbtn('lab__first', 'first', 'First step', () => this.stepper.first());
    this.bPrev = pbtn('lab__prev', 'prev', 'Previous step', () => this.stepper.prev());
    this.bPlay = pbtn('lab__play', 'play', 'Play', () => this.stepper.toggle());
    this.bNext = pbtn('lab__next', 'next', 'Next step', () => this.stepper.next());
    this.bLast = pbtn('lab__last', 'last', 'Last step', () => this.stepper.last());
    const speedId = `lab-speed-${n}`;
    this.speed = h('input', { type: 'range', id: speedId, min: '1', max: '5', step: '1', value: '3', class: 'lab__speed-input', 'aria-valuetext': SPEED_NAMES[2] });
    this.speed.addEventListener('input', () => {
      const i = Number(this.speed.value) - 1;
      this.speed.setAttribute('aria-valuetext', SPEED_NAMES[i]);
      this.stepper.setDelay(SPEEDS[i]);
    });
    this.player = h('div', { class: 'lab__player', role: 'group', 'aria-label': 'Step player' },
      h('div', { class: 'lab__pbtns' }, this.bFirst, this.bPrev, this.bPlay, this.bNext, this.bLast),
      h('label', { class: 'lab__speed', for: speedId }, h('span', { text: 'Speed' }), this.speed));

    this.controls = h('div', { class: 'lab__controls' });
    this.stats = h('div', { class: 'lab__stats' });
    this.logList = h('ol', { class: 'lab__log-list' });
    this.logSummary = h('summary', { text: 'Step log' });
    this.log = h('details', { class: 'lab__log' }, this.logSummary, this.logList);
    this.live = h('div', { class: 'sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    const hint = h('p', { class: 'lab__hint', id: hintId },
      'Keys (when the lab has focus): ', h('kbd', { text: 'Space' }), ' play/pause · ', h('kbd', { text: '←' }), ' ', h('kbd', { text: '→' }), ' step · ',
      h('kbd', { text: 'Home' }), ' ', h('kbd', { text: 'End' }), ' first/last · ', h('kbd', { text: 'F' }), ' fullscreen');

    this.win = h('section', { class: 'lab', 'aria-labelledby': titleId },
      h('header', { class: 'lab__bar' },
        h('span', { class: 'lab__dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
        h('h3', { class: 'lab__title', id: titleId, text: label }),
        h('div', { class: 'lab__tools' }, this.btnText, this.btnFs)),
      h('div', { class: 'lab__body' },
        this.stage, this.caption, this.player, this.controls,
        h('div', { class: 'lab__foot' }, this.stats, this.log), hint),
      this.live);

    this.fallback = h('div', { class: 'lab__fallback', hidden: true }, ...fallback);
    this.replaceChildren(this.win, this.fallback);

    this.onFrame = () => {};
    this.stepper = new Stepper({
      delay: SPEEDS[2],
      onFrame: (frame, info) => this.showFrame(frame, info),
      onState: (s) => this.syncPlayer(s),
    });
    this.syncPlayer(this.stepper.state());

    this.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('fullscreenchange', () => this.syncFullscreen());
    document.addEventListener('webkitfullscreenchange', () => this.syncFullscreen());

    this.mountModule();
  }

  async mountModule() {
    const src = this.getAttribute('src');
    if (!src) return;
    try {
      const mod = await import(new URL(src, document.baseURI).href);
      await mod.mount(this);
    } catch (err) {
      console.error(`<cs-lab> failed to load ${src}`, err);
      this.say('Sorry, this lab failed to load. The text around it still explains everything.');
      this.fallback.hidden = false;
      this.win.classList.add('is-broken');
    }
  }

  /* ---------------- trace playback ---------------- */
  load(trace, { autoplay = true } = {}) {
    this.trace = trace;
    this.logList.replaceChildren(...trace.map((f, i) => h('li', {},
      h('button', { type: 'button', class: 'lab__log-item', onclick: () => this.stepper.goTo(i) }, f.message))));
    this.logSummary.textContent = `Step log (${trace.length} step${trace.length === 1 ? '' : 's'})`;
    this.stepper.load(trace, { autoplay: autoplay && trace.length > 1 });
  }

  showFrame(frame, info) {
    this.stepEl.textContent = `Step ${info.index + 1}/${info.length}`;
    this.msgEl.textContent = frame.message;
    this.live.textContent = `Step ${info.index + 1} of ${info.length}. ${frame.message}`;
    [...this.logList.children].forEach((li, i) => {
      const b = li.firstChild;
      if (i === info.index) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    try { this.onFrame(frame, info); } catch (err) { console.error(err); }
  }

  say(message) {
    this.stepEl.textContent = 'Note';
    this.msgEl.textContent = message;
    this.live.textContent = message;
  }

  tweenMs() {
    if (this.reducedMotion) return 0;
    return Math.min(520, Math.round(this.stepper.delay * 0.55));
  }

  syncPlayer(s) {
    const empty = s.length === 0;
    this.bFirst.disabled = empty || s.atStart;
    this.bPrev.disabled = empty || s.atStart;
    this.bNext.disabled = empty || s.atEnd;
    this.bLast.disabled = empty || s.atEnd;
    this.bPlay.disabled = empty || s.length < 2;
    const playing = s.playing;
    this.bPlay.setAttribute('aria-label', playing ? 'Pause' : s.atEnd && s.length > 1 ? 'Replay' : 'Play');
    this.bPlay.title = this.bPlay.getAttribute('aria-label');
    const icon = playing ? 'pause' : s.atEnd && s.length > 1 ? 'replay' : 'play';
    if (this.bPlay.dataset.icon !== icon) { this.bPlay.innerHTML = ICONS[icon]; this.bPlay.dataset.icon = icon; }
    this.win.classList.toggle('is-playing', playing);
  }

  /* ---------------- keyboard ---------------- */
  onKey(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (isTyping(t)) return;
    const onWidget = t instanceof HTMLElement && t.matches('button, a, summary');
    switch (e.key) {
      case ' ':
      case 'Spacebar':
        if (onWidget) return; // let buttons activate normally
        e.preventDefault(); this.stepper.toggle(); break;
      case 'ArrowRight': e.preventDefault(); this.stepper.next(); break;
      case 'ArrowLeft': e.preventDefault(); this.stepper.prev(); break;
      case 'Home': e.preventDefault(); this.stepper.first(); break;
      case 'End': e.preventDefault(); this.stepper.last(); break;
      case 'f': case 'F': e.preventDefault(); this.toggleFullscreen(); break;
      case 'Escape':
        if (this.win.classList.contains('is-overlay')) { e.preventDefault(); this.exitOverlay(); }
        break;
      case 'Tab':
        if (this.win.classList.contains('is-overlay')) this.trapTab(e);
        break;
      default:
    }
  }

  trapTab(e) {
    const items = [...this.win.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex="0"], a[href]')]
      .filter((x) => isShown(x) || x === document.activeElement);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* ---------------- views ---------------- */
  toggleTextView(force) {
    const on = typeof force === 'boolean' ? force : this.textView.hidden;
    this.textView.hidden = !on;
    this.canvas.hidden = on;
    this.btnText.setAttribute('aria-pressed', String(on));
    this.win.classList.toggle('is-textview', on);
  }

  isFullscreen() {
    return (document.fullscreenElement || document.webkitFullscreenElement) === this.win || this.win.classList.contains('is-overlay');
  }

  async toggleFullscreen() {
    if (this.isFullscreen()) {
      if (this.win.classList.contains('is-overlay')) this.exitOverlay();
      else await (document.exitFullscreen?.() || document.webkitExitFullscreen?.());
      return;
    }
    const req = this.win.requestFullscreen || this.win.webkitRequestFullscreen;
    if (req && (document.fullscreenEnabled || document.webkitFullscreenEnabled)) {
      try { await req.call(this.win); return; } catch { /* fall through to overlay */ }
    }
    this.enterOverlay();
  }

  enterOverlay() {
    this.returnFocus = document.activeElement;
    this.win.classList.add('is-overlay');
    document.documentElement.classList.add('has-lab-overlay');
    this.syncFullscreen();
    this.btnFs.focus();
  }

  exitOverlay() {
    this.win.classList.remove('is-overlay');
    document.documentElement.classList.remove('has-lab-overlay');
    this.syncFullscreen();
    this.btnFs.focus();
  }

  syncFullscreen() {
    const on = this.isFullscreen();
    this.win.classList.toggle('is-fullscreen', on);
    this.btnFs.setAttribute('aria-pressed', String(on));
    this.btnFs.querySelector('.lab__fs-label').textContent = on ? 'Exit fullscreen' : 'Fullscreen';
    this.btnFs.querySelector('.lab__fs-icon').textContent = on ? '⤡' : '⤢';
    if (!on && this.contains(document.activeElement) === false && this.wasFs) this.btnFs.focus();
    if (on && !this.win.contains(document.activeElement)) this.btnFs.focus();
    this.wasFs = on;
  }
}

if (!customElements.get('cs-lab')) customElements.define('cs-lab', CsLab);
