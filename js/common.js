/**
 * common.js — shared runtime for every page of the site (ES module, no deps).
 *
 * Usage (in any page):
 *   <body data-page="about" data-world="HOME">
 *   <script type="module">
 *     import { initCommon, addCoins } from './js/common.js';
 *     initCommon();               // injects sky, HUD, nav, footer, FX layers
 *   </script>
 *
 * Everything persisted lives in localStorage under the "bl." prefix:
 *   bl.coins   (number)   bl.xp     (number, total)   bl.sound ("on" | "off")
 *   bl.awards  (string[] of one-time award ids)       bl.daily (date map)
 * Page-specific data should use storage.get/set('<page>.<thing>') -> "bl.<page>.<thing>".
 */

export const XP_PER_LEVEL = 100;
export const PREFIX = 'bl.';

/** Root URL of the site, derived from this module's location (works on 404 pages at any depth). */
export const SITE_ROOT = new URL('../', import.meta.url);
/** Resolve a site-relative path ("assets/coin.svg") to an absolute URL string. */
export const siteUrl = (path = '') => new URL(path.replace(/^\.?\//, ''), SITE_ROOT).href;

/* ------------------------------------------------------------------ */
/* Storage                                                            */
/* ------------------------------------------------------------------ */
const mem = new Map(); // fallback when localStorage is unavailable (private mode etc.)
function rawGet(key) { try { return localStorage.getItem(key); } catch { return mem.has(key) ? mem.get(key) : null; } }
function rawSet(key, v) { try { localStorage.setItem(key, v); } catch { mem.set(key, v); } }
function rawDel(key) { try { localStorage.removeItem(key); } catch { mem.delete(key); } }

/**
 * Namespaced JSON storage. Keys are automatically prefixed with "bl.".
 *   storage.get('agenda.events', [])  -> reads localStorage["bl.agenda.events"]
 *   storage.set('agenda.events', arr)
 *   storage.remove('agenda.events')
 */
export const storage = {
  get(key, fallback = null) {
    const v = rawGet(PREFIX + key);
    if (v === null) return fallback;
    try { return JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) { rawSet(PREFIX + key, JSON.stringify(value)); },
  remove(key) { rawDel(PREFIX + key); },
};

/* ------------------------------------------------------------------ */
/* Game state (coins / xp / level)                                    */
/* ------------------------------------------------------------------ */
const listeners = new Set();
const num = (k) => { const n = Number(storage.get(k, 0)); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };

/** Compute derived level info from total XP. */
export function levelFromXP(xp) {
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const xpInLevel = xp % XP_PER_LEVEL;
  return { level, xpInLevel, xpToNext: XP_PER_LEVEL - xpInLevel, progress: xpInLevel / XP_PER_LEVEL };
}

/**
 * Current snapshot.
 * @returns {{coins:number, xp:number, level:number, xpInLevel:number, xpToNext:number, progress:number, sound:boolean}}
 */
export function getState() {
  const xp = num('xp');
  return { coins: num('coins'), xp, ...levelFromXP(xp), sound: isSoundOn() };
}

/**
 * Subscribe to state changes. cb(state, event) where event = {type:'coins'|'xp'|'sound'|'reset'|'sync', delta?, levelUp?}
 * @returns {() => void} unsubscribe
 */
export function onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }
function emit(event) { const s = getState(); listeners.forEach((cb) => { try { cb(s, event); } catch (e) { console.error(e); } }); }

/** Resolve an origin ({x,y} | Element | Event) to viewport coordinates, or null. */
export function pointOf(src) {
  if (!src) return null;
  if (typeof src.x === 'number' && typeof src.y === 'number' && !(src instanceof Element)) {
    // Keyboard-triggered clicks report 0,0 — fall back to the target element.
    if (src instanceof Event && src.x === 0 && src.y === 0 && src.currentTarget instanceof Element) return pointOf(src.currentTarget);
    return { x: src.x, y: src.y };
  }
  if (src instanceof Event) return pointOf(src.currentTarget || src.target);
  if (src.el instanceof Element) return pointOf(src.el);
  if (src instanceof Element) { const r = src.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  return null;
}

function hudPoint(sel) { const el = document.querySelector(sel); return el ? pointOf(el) : null; }

/**
 * Add (or with negative n, remove) coins.
 * @param {number} n
 * @param {{x:number,y:number}|Element|Event} [origin]  where to show the "+n" pop (defaults to the HUD counter)
 * @param {{silent?:boolean, sound?:boolean}} [opts]
 * @returns {number} new coin total
 */
export function addCoins(n = 1, origin, opts = {}) {
  n = Math.trunc(n) || 0;
  const coins = Math.max(0, num('coins') + n);
  storage.set('coins', coins);
  if (!opts.silent) {
    const p = pointOf(origin) || hudPoint('[data-hud="coins"]');
    if (p) {
      if (n > 0 && origin) spawnCoin(p.x, p.y);
      popText(`${n >= 0 ? '+' : ''}${n}`, p.x, p.y - (origin ? 18 : 0), { variant: n >= 0 ? 'coin' : 'bad', icon: 'coin' });
    }
    if (opts.sound !== false) playSound(n >= 0 ? 'coin' : 'error');
  }
  bumpHud('coins');
  emit({ type: 'coins', delta: n });
  return coins;
}

/**
 * Spend coins if affordable. Returns true on success (plays error + returns false otherwise).
 */
export function spendCoins(n, origin) {
  if (num('coins') < n) { playSound('error'); return false; }
  addCoins(-n, origin, { sound: false });
  playSound('click');
  return true;
}

/**
 * Add XP. Shows the level-up banner (+ sound + confetti) whenever a multiple of 100 XP is crossed.
 * @param {number} n
 * @param {{x:number,y:number}|Element|Event} [origin]
 * @param {{silent?:boolean}} [opts]
 * @returns {{xp:number, level:number, leveledUp:boolean}}
 */
export function addXP(n = 10, origin, opts = {}) {
  n = Math.max(0, Math.trunc(n) || 0);
  const before = levelFromXP(num('xp')).level;
  const xp = num('xp') + n;
  storage.set('xp', xp);
  const { level } = levelFromXP(xp);
  const leveledUp = level > before;
  if (!opts.silent) {
    const p = pointOf(origin);
    if (p) popText(`+${n} XP`, p.x, p.y - 30, { variant: 'xp' });
  }
  bumpHud('xp');
  if (leveledUp) showLevelUp(level);
  emit({ type: 'xp', delta: n, levelUp: leveledUp });
  return { xp, level, leveledUp };
}

/**
 * Remove XP (e.g. when undoing a completed quest so rewards can't be farmed). Never goes below 0,
 * never shows a level-up. Shows a red "-n XP" pop at origin if given.
 * @returns {{xp:number, level:number}}
 */
export function removeXP(n = 0, origin, opts = {}) {
  n = Math.max(0, Math.trunc(n) || 0);
  const xp = Math.max(0, num('xp') - n);
  storage.set('xp', xp);
  if (!opts.silent) {
    const p = pointOf(origin);
    if (p) popText(`-${n} XP`, p.x, p.y - 30, { variant: 'bad' });
  }
  bumpHud('xp');
  emit({ type: 'xp', delta: -n, levelUp: false });
  return { xp, level: levelFromXP(xp).level };
}

/**
 * Grant a reward only once ever (persisted in bl.awards). Good for "first event created" etc.
 * @param {string} id unique id, e.g. "agenda.first-event"
 * @param {{xp?:number, coins?:number, origin?:any, title?:string, message?:string}} reward
 * @returns {boolean} true if it was granted now
 */
export function awardOnce(id, { xp = 0, coins = 0, origin, title = 'ACHIEVEMENT!', message } = {}) {
  const awards = storage.get('awards', []);
  if (awards.includes(id)) return false;
  awards.push(id); storage.set('awards', awards);
  if (coins) addCoins(coins, origin);
  if (xp) addXP(xp, origin);
  if (message) toast(message, { title, variant: 'success', icon: 'star' });
  return true;
}
/** Has a one-time award already been granted? */
export const hasAward = (id) => storage.get('awards', []).includes(id);

/**
 * Grant a reward at most once per calendar day for a given id (e.g. daily visit bonus).
 * @returns {boolean} granted
 */
export function dailyBonus(id, { xp = 10, coins = 0, message = `DAILY BONUS! +${xp} XP` } = {}) {
  const d = new Date(); // local calendar day (toISOString would be UTC and can be off by one)
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const map = storage.get('daily', {});
  if (map[id] === today) return false;
  map[id] = today; storage.set('daily', map);
  // let the page render first so the banner/toast doesn't fight with layout
  setTimeout(() => {
    if (coins) addCoins(coins, null, { silent: true });
    if (xp) addXP(xp, null, { silent: true });
    toast(message, { title: 'WELCOME BACK', variant: 'xp', icon: 'star' });
  }, 700);
  return true;
}

/** Wipe coins / xp / awards (keeps sound preference and page data). */
export function resetProgress() {
  ['coins', 'xp', 'awards', 'daily'].forEach((k) => storage.remove(k));
  emit({ type: 'reset' });
}

// keep multiple tabs in sync
window.addEventListener('storage', (e) => {
  if (!e.key || !e.key.startsWith(PREFIX)) return;
  if (e.key === PREFIX + 'sound') updateSoundToggle();
  emit({ type: 'sync' });
});

/* ------------------------------------------------------------------ */
/* Sound — tiny original WebAudio synth. OFF by default, persisted.    */
/* ------------------------------------------------------------------ */
let audioCtx = null;
let master = null;
export function isSoundOn() { return rawGet(PREFIX + 'sound') === '"on"'; }
export function setSound(on) {
  storage.set('sound', on ? 'on' : 'off');
  if (on) { ensureAudio(); playSound('click'); }
  updateSoundToggle();
  emit({ type: 'sound' });
}
export function toggleSound() { setSound(!isSoundOn()); return isSoundOn(); }

function ensureAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
    master = audioCtx.createGain();
    master.gain.value = 0.18;
    master.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

function tone({ f, to, t = 0, d = 0.1, type = 'square', v = 0.5 }) {
  const ctx = audioCtx; const start = ctx.currentTime + t;
  const osc = ctx.createOscillator(); const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + d);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(v, start + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, start + d);
  osc.connect(g).connect(master);
  osc.start(start); osc.stop(start + d + 0.02);
}

const SOUNDS = {
  // sparkly three-note rise (triangle) — our "coin"
  // original 'sparkle ting': a quick pitch-bent chirp plus two soft major-third glints (E6 → G#6)
  coin:    () => { tone({ f: 1200, to: 2400, d: 0.09, type: 'triangle', v: 0.45 }); tone({ f: 1319, t: 0.07, d: 0.05, type: 'sine', v: 0.3 }); tone({ f: 1661, t: 0.11, d: 0.09, type: 'sine', v: 0.25 }); },
  // springy upward sweep
  jump:    () => tone({ f: 260, to: 820, d: 0.18, type: 'square', v: 0.3 }),
  // cheerful arpeggio + held chord
  levelUp: () => { [523, 659, 784, 1046, 1318].forEach((f, i) => tone({ f, t: i * 0.08, d: 0.12, type: 'square', v: 0.28 })); tone({ f: 1568, t: 0.42, d: 0.4, type: 'triangle', v: 0.35 }); },
  // short UI blip
  click:   () => tone({ f: 1320, d: 0.035, type: 'square', v: 0.2 }),
  // soft "nope" — two low descending notes
  error:   () => { tone({ f: 330, to: 220, d: 0.12, type: 'sawtooth', v: 0.22 }); tone({ f: 220, to: 140, t: 0.12, d: 0.18, type: 'sawtooth', v: 0.22 }); },
  // bubbly pop for "item collected"
  powerup: () => { [392, 523, 659, 784, 988, 1175].forEach((f, i) => tone({ f, t: i * 0.04, d: 0.07, type: 'triangle', v: 0.35 })); },
  // block bump thud
  bump:    () => tone({ f: 180, to: 90, d: 0.08, type: 'square', v: 0.3 }),
};
/** Play a named sound if sound is ON. Names: coin, jump, levelUp, click, error, powerup, bump */
export function playSound(name) {
  if (!isSoundOn() || !SOUNDS[name]) return;
  if (!ensureAudio()) return;
  try { SOUNDS[name](); } catch { /* ignore audio errors */ }
}
/** Convenience: sfx.coin(), sfx.jump() ... */
export const sfx = Object.fromEntries(Object.keys(SOUNDS).map((k) => [k, () => playSound(k)]));

/* ------------------------------------------------------------------ */
/* FX helpers                                                         */
/* ------------------------------------------------------------------ */
export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function fxLayer() {
  let l = document.querySelector('.fx-layer');
  if (!l) { l = document.createElement('div'); l.className = 'fx-layer'; l.setAttribute('aria-hidden', 'true'); document.body.appendChild(l); }
  return l;
}

/**
 * Floating score text, e.g. popText('+10', x, y, {variant:'coin'|'xp'|'heart'|'bad', icon:'coin'})
 */
export function popText(text, x, y, { variant = 'coin', icon } = {}) {
  const el = document.createElement('span');
  el.className = `pop-score${variant !== 'coin' ? ` pop-score--${variant}` : ''}`;
  el.style.left = `${x}px`; el.style.top = `${y}px`;
  if (icon === 'coin') { const s = document.createElement('i'); s.className = 'sprite sprite-coin'; s.style.width = '10px'; s.style.height = '15px'; el.append(s); }
  el.append(text);
  fxLayer().appendChild(el);
  setTimeout(() => el.remove(), 1100);
  return el;
}

function spawnCoin(x, y) {
  if (prefersReducedMotion()) return;
  const c = document.createElement('i');
  c.className = 'pop-coin'; c.style.left = `${x}px`; c.style.top = `${y}px`;
  fxLayer().appendChild(c);
  setTimeout(() => c.remove(), 800);
}

const RAINBOW = ['#FF4F9A', '#FF9F5A', '#FFD84D', '#7CF2C4', '#7FD1FF', '#B79CFF', '#FF2E88'];
/**
 * Confetti / sparkle burst at a point (or element / event).
 * @param {any} origin  {x,y} | Element | Event (defaults to screen centre)
 * @param {{count?:number, spread?:number, shapes?:Array<'square'|'heart'|'star'>}} [opts]
 */
export function burst(origin, { count = 24, spread = 160, shapes = ['square', 'square', 'heart', 'star'] } = {}) {
  if (prefersReducedMotion()) return;
  const p = pointOf(origin) || { x: innerWidth / 2, y: innerHeight / 2 };
  const layer = fxLayer();
  for (let i = 0; i < count; i++) {
    const el = document.createElement('i');
    const shape = shapes[i % shapes.length];
    el.className = `confetti${shape !== 'square' ? ` confetti--${shape}` : ''}`;
    const a = Math.random() * Math.PI * 2;
    const r = spread * (0.4 + Math.random() * 0.6);
    el.style.left = `${p.x}px`; el.style.top = `${p.y}px`;
    el.style.setProperty('--dx', `${Math.cos(a) * r}px`);
    el.style.setProperty('--dy', `${Math.sin(a) * r - 40}px`);
    el.style.setProperty('--rot', `${(Math.random() * 2 - 1) * 540}deg`);
    el.style.setProperty('--c', RAINBOW[i % RAINBOW.length]);
    el.style.setProperty('--s', `${4 * (1 + Math.floor(Math.random() * 3))}px`);
    el.style.setProperty('--t', `${0.7 + Math.random() * 0.6}s`);
    layer.appendChild(el);
    setTimeout(() => el.remove(), 1400);
  }
}

/** Big "LEVEL UP!" banner + sound + confetti. Called automatically by addXP. */
export function showLevelUp(level = getState().level) {
  document.querySelectorAll('.levelup').forEach((n) => n.remove());
  const el = document.createElement('div');
  el.className = 'levelup';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="levelup__ribbon">LEVEL UP!</span><span class="levelup__sub">YOU REACHED LV ${level}</span>`;
  document.body.appendChild(el);
  playSound('levelUp');
  burst({ x: innerWidth / 2, y: innerHeight * 0.38 }, { count: 48, spread: 260 });
  setTimeout(() => el.remove(), 2500);
}

let toastStack = null;
/**
 * Toast notification (announced politely to screen readers).
 * @param {string} message
 * @param {{title?:string, variant?:'info'|'success'|'error'|'coin'|'xp', icon?:'coin'|'heart'|'star'|null, duration?:number}} [opts]
 */
export function toast(message, { title, variant = 'info', icon = 'heart', duration = 3200 } = {}) {
  if (!toastStack) {
    toastStack = document.createElement('div');
    toastStack.className = 'toast-stack';
    toastStack.setAttribute('role', 'status');
    toastStack.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastStack);
  }
  const t = document.createElement('div');
  t.className = `toast toast--${variant}`;
  if (icon) { const i = document.createElement('i'); i.className = `sprite sprite-${icon}`; i.setAttribute('aria-hidden', 'true'); t.appendChild(i); }
  const body = document.createElement('div');
  if (title) { const h = document.createElement('strong'); h.className = 'toast__title'; h.textContent = title; body.appendChild(h); }
  body.appendChild(document.createTextNode(message));
  t.appendChild(body);
  toastStack.appendChild(t);
  while (toastStack.children.length > 4) toastStack.firstElementChild.remove();
  setTimeout(() => { t.classList.add('is-leaving'); setTimeout(() => t.remove(), 260); }, duration);
  return t;
}

/* ------------------------------------------------------------------ */
/* Modal helpers for <dialog class="px-modal">                         */
/* ------------------------------------------------------------------ */
/** Open a <dialog>. Clicking the backdrop or any [data-close] element closes it. Esc works natively. */
export function openModal(dialog) {
  if (!dialog) return;
  if (!dialog.dataset.blBound) {
    dialog.dataset.blBound = '1';
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog || e.target.closest('[data-close]')) closeModal(dialog);
    });
  }
  if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  playSound('click');
}
export function closeModal(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
}

/** Escape a string for safe insertion into innerHTML. */
export const escapeHTML = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ------------------------------------------------------------------ */
/* Bonus blocks: <button class="bonus-block" data-bonus-block data-coins="3" aria-label="Heart block">  */
/* ------------------------------------------------------------------ */
/** Wire every un-wired [data-bonus-block] inside root. Each bump = +1 coin until data-coins runs out. */
export function bindBonusBlocks(root = document) {
  root.querySelectorAll('[data-bonus-block]:not([data-bl-bound])').forEach((b) => {
    b.dataset.blBound = '1';
    const id = b.dataset.blockId; // optional: persist "empty" state per block id for today
    const max = Number(b.dataset.coins || 1);
    const storeKey = id ? `blocks.${id}` : null;
    let left = storeKey ? storage.get(storeKey, max) : max;
    const label = b.getAttribute('aria-label') || 'Bonus block';
    const sync = () => {
      b.classList.toggle('is-empty', left <= 0);
      b.setAttribute('aria-label', left > 0 ? `${label}: ${left} coin${left === 1 ? '' : 's'} inside. Press to bump.` : `${label}: empty`);
      b.setAttribute('aria-disabled', left <= 0 ? 'true' : 'false');
    };
    sync();
    b.addEventListener('click', (e) => {
      if (left <= 0) { playSound('bump'); b.classList.remove('is-bumped'); void b.offsetWidth; b.classList.add('is-bumped'); return; }
      left -= 1;
      if (storeKey) storage.set(storeKey, left);
      b.classList.remove('is-bumped'); void b.offsetWidth; b.classList.add('is-bumped');
      playSound('bump');
      const r = b.getBoundingClientRect();
      addCoins(1, { x: r.left + r.width / 2, y: r.top - 6 });
      sync();
      if (left === 0) burst(b, { count: 14, spread: 90 });
      b.dispatchEvent(new CustomEvent('bl:bump', { bubbles: true, detail: { left } }));
    });
  });
}

/* ------------------------------------------------------------------ */
/* Layout injection: sky, HUD, nav, footer                             */
/* ------------------------------------------------------------------ */
export const NAV_ITEMS = [
  { id: 'about', href: 'index.html', label: 'ABOUT', icon: 'assets/star.svg' },
  { id: 'agenda', href: 'agenda.html', label: 'AGENDA', icon: 'assets/heart.svg' },
  { id: 'glossary', href: 'cs/', label: 'CS GLOSSARY', icon: 'assets/sparkle.svg' },
];

function skyMarkup() {
  const clouds = [
    { y: '9%', w: 220, dur: 95, delay: -20 },
    { y: '22%', w: 150, dur: 70, delay: -55, o: 0.85 },
    { y: '38%', w: 260, dur: 120, delay: -90, o: 0.75 },
    { y: '58%', w: 120, dur: 60, delay: -10, o: 0.7 },
  ];
  const sparkles = [[8, 16], [26, 8], [44, 30], [63, 12], [78, 40], [90, 22], [16, 52], [54, 62], [86, 70], [34, 78]];
  return `
    <div class="sky__rainbow"></div>
    ${clouds.map((c, i) => `<div class="sky__cloud" style="--y:${c.y};--w:${c.w}px;--dur:${c.dur}s;--delay:${c.delay}s;--o:${c.o ?? 0.95};--rest-x:${10 + i * 22}vw"></div>`).join('')}
    ${sparkles.map(([x, y], i) => `<div class="sky__sparkle" style="--x:${x}%;--y:${y}%;--delay:${-(i * 0.37).toFixed(2)}s;--dur:${2 + (i % 3) * 0.6}s"></div>`).join('')}
    <div class="sky__hills"></div>`;
}

function headerMarkup(page, world) {
  const nav = NAV_ITEMS.map((n) => `
        <li><a class="top-nav__link" href="${siteUrl(n.href)}"${n.id === page ? ' aria-current="page"' : ''}>
          <img src="${siteUrl(n.icon)}" alt="" width="14" height="14">${n.label}</a></li>`).join('');
  return `
    <div class="hud on-dark" aria-label="Game status">
      <div class="hud__group hud__player">
        <i class="sprite sprite-heart hud__heart" aria-hidden="true"></i>
        <div class="hud__xp" data-hud="xp">
          <span class="hud__label"><span class="hud__name">BRUNA</span> <span data-hud="level">LV 1</span> <span class="hud__label--long">· XP <span data-hud="xptext">0/100</span></span></span>
          <div class="xp-bar" role="progressbar" aria-label="Experience to next level" aria-valuemin="0" aria-valuemax="${XP_PER_LEVEL}" aria-valuenow="0">
            <div class="xp-bar__fill"></div>
          </div>
        </div>
      </div>
      <div class="hud__group hud__world">
        <span class="hud__stage"><span class="sr-only">Stage: </span>${escapeHTML(world)}</span>
      </div>
      <div class="hud__group">
        <div class="hud__coins" data-hud="coins" aria-label="Coins">
          <i class="sprite sprite-coin spin" aria-hidden="true"></i><span class="hud__value" data-hud="coincount">0</span>
        </div>
      </div>
      <div class="hud__group hud__time">
        <svg class="hud__clock" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M2 0h4v1H2zM1 1h1v1H1zM6 1h1v1H6zM0 2h1v4H0zM7 2h1v4H7zM1 6h1v1H1zM6 6h1v1H6zM2 7h4v1H2zM4 2h1v2H4zM4 4h2v1H4z"/></svg>
        <span class="sr-only">Local time </span><time class="hud__value" data-hud="clock">--:--</time>
      </div>
    </div>
    <nav class="top-nav" aria-label="Main">
      <div class="top-nav__inner">
        <a class="top-nav__brand" href="${siteUrl('index.html')}" aria-label="Bruna Lima — home">
          <i class="sprite sprite-heart" aria-hidden="true"></i><span class="top-nav__brand-text">BRUNA.LIMA</span>
        </a>
        <ul class="top-nav__links">${nav}
        </ul>
        <div class="top-nav__tools">
          <button type="button" class="px-btn px-btn--sm px-btn--lav sound-toggle" aria-pressed="false" data-sound-toggle>
            <svg class="sound-toggle__icon" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M0 3h2v2H0zM2 2h1v4H2zM3 1h1v6H3z"/><path class="sound-toggle__waves" fill="currentColor" d="M5 3h1v2H5zM6 1h1v1H6zM6 6h1v1H6zM7 2h1v4H7z"/></svg>
            <span class="sound-toggle__text">SOUND OFF</span>
          </button>
        </div>
      </div>
    </nav>`;
}

function footerMarkup() {
  const year = new Date().getFullYear();
  return `
    <div class="ground__inner">
      <div class="ground__plate">
        <span class="pixel-xs">© ${year} BRUNA LIMA</span>
        Made with <span aria-hidden="true">♥</span><span class="sr-only">love</span>, pixels and vanilla JS.
      </div>
      <div class="ground__plate">
        <span class="pixel-xs">CONTINUE?</span>
        <a href="https://github.com/BrunaLimaa" rel="noopener" target="_blank">GitHub</a> ·
        <a href="https://www.linkedin.com/in/bruna-lima-30a70b273/" rel="noopener" target="_blank">LinkedIn</a>
      </div>
    </div>`;
}

function updateSoundToggle() {
  document.querySelectorAll('[data-sound-toggle]').forEach((btn) => {
    const on = isSoundOn();
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? 'Sound on — press to turn off' : 'Sound off — press to turn on');
    const txt = btn.querySelector('.sound-toggle__text'); if (txt) txt.textContent = on ? 'SOUND ON' : 'SOUND OFF';
    const waves = btn.querySelector('.sound-toggle__waves'); if (waves) waves.style.display = on ? '' : 'none';
  });
}

let prevHud = null;
function renderHud(state = getState()) {
  const q = (s) => document.querySelector(`[data-hud="${s}"]`);
  const cc = q('coincount'); if (cc) cc.textContent = String(state.coins);
  const lv = q('level'); if (lv) lv.textContent = `LV ${state.level}`;
  const xt = q('xptext'); if (xt) xt.textContent = `${state.xpInLevel}/${XP_PER_LEVEL}`;
  const bar = document.querySelector('.hud .xp-bar');
  if (bar) { bar.style.setProperty('--xp', `${Math.round(state.progress * 100)}%`); bar.setAttribute('aria-valuenow', String(state.xpInLevel)); bar.setAttribute('aria-valuetext', `Level ${state.level}, ${state.xpInLevel} of ${XP_PER_LEVEL} XP`); }
  const fill = document.querySelector('.hud .xp-bar__fill'); if (fill) fill.style.width = `${Math.round(state.progress * 100)}%`;
  prevHud = state;
}
function bumpHud(which) {
  const el = document.querySelector(`[data-hud="${which}"]`);
  if (!el) return;
  el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
}

function startClock() {
  const el = document.querySelector('[data-hud="clock"]');
  if (!el) return;
  const tick = () => {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    el.textContent = `${hh}:${mm}`;
    el.dateTime = `${hh}:${mm}`;
  };
  tick();
  setInterval(tick, 1000 * 15);
}

let initialised = false;
/**
 * Initialise the shared chrome. Safe to call once per page.
 * @param {{page?:string, world?:string, dailyXP?:number|false}} [opts]
 *   page  — 'about' | 'agenda' | '404' (defaults to <body data-page>)
 *   world — HUD stage name chip (defaults to <body data-world> or 'HOME')
 *   dailyXP — XP granted once per day per page (default 10, false to disable)
 */
export function initCommon(opts = {}) {
  if (initialised) return;
  initialised = true;
  const body = document.body;
  const page = opts.page || body.dataset.page || '';
  const world = opts.world || body.dataset.world || 'HOME';

  // skip link
  if (!document.querySelector('.skip-link')) {
    const a = document.createElement('a');
    a.className = 'skip-link'; a.href = '#main'; a.textContent = 'Skip to content';
    body.prepend(a);
  }
  // sky
  let sky = document.querySelector('.sky');
  if (!sky) { sky = document.createElement('div'); sky.className = 'sky'; sky.setAttribute('aria-hidden', 'true'); body.prepend(sky); }
  if (!sky.children.length) sky.innerHTML = skyMarkup();
  // header
  let header = document.getElementById('site-header');
  if (!header) { header = document.createElement('header'); header.id = 'site-header'; document.querySelector('.skip-link').after(header); }
  header.classList.add('site-header');
  header.innerHTML = headerMarkup(page, world);
  // footer
  let footer = document.getElementById('site-footer');
  if (!footer) { footer = document.createElement('footer'); footer.id = 'site-footer'; body.appendChild(footer); }
  footer.classList.add('ground');
  footer.innerHTML = footerMarkup();

  header.querySelector('[data-sound-toggle]').addEventListener('click', () => toggleSound());
  updateSoundToggle();
  renderHud();
  onChange((s) => renderHud(s));
  startClock();
  bindBonusBlocks();

  // generic click blip on any element with data-sfx="<sound>"
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-sfx]');
    if (t) playSound(t.dataset.sfx || 'click');
  });

  const dailyXP = opts.dailyXP ?? 10;
  if (dailyXP && page && page !== '404') dailyBonus(`visit.${page}`, { xp: dailyXP });
}
