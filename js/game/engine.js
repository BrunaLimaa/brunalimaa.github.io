/**
 * engine.js — "BUG HUNT", a tiny original pink programmer platformer that lives behind
 * the About page content, below the hero rainbow.
 *
 *   import { initGameStage } from './game/engine.js';
 *   initGameStage({ startAfter: document.querySelector('.hero__trail'), contentRoot: document.getElementById('main') });
 *
 * Layers (all position:fixed, clipped to the region between `startAfter` and the end of `contentRoot`):
 *   .game-stage  — parallax scenery canvas, behind the page content
 *   .game-fg     — world canvas (ground, blocks, mobs, player). Behind content while idle,
 *                  raised above content while playing (pointer-events: none, so links still work)
 *   .game-ui     — PLAY/PAUSE button, mini HUD, touch controls, game-over prompt
 * Keys are only captured while playing and while focus is not on an interactive element.
 */
import { addCoins, addXP, awardOnce, burst, playSound, prefersReducedMotion, storage, getState, onChange, siteUrl } from '../common.js';
import { TILE, PHYS, stepPlayer, primaryHeadHit, playerVsMob, overlaps, clamp } from './physics.js';
import { buildLevel, blockAt, T, GROUND_ROW } from './level.js';
import { createMob, updateMob, defeatMob, resetMob, mobStandsOn } from './entities.js';
import { getSprites, getTiles } from './sprites.js';
import { createScenery, binaryTree } from './scenery.js';
import { createInput } from './input.js';

const FONT = '"Press Start 2P", ui-monospace, monospace';
const STEP = 1 / 60;
const BLOCK_RESPAWN = 22;
const COIN_RESPAWN = 28;
const MAX_HEARTS = 3;

/**
 * @param {{startAfter: Element, contentRoot: Element, mount?: Element, title?: string}} opts
 * @returns {{play():void, pause():void, toggle():void, destroy():void, get state():string, debug:object}}
 */
export function initGameStage({ startAfter, contentRoot, mount = document.body, title = 'Bug Hunt' } = {}) {
  if (!startAfter || !contentRoot) throw new Error('initGameStage: startAfter and contentRoot are required');
  const reduced = prefersReducedMotion();

  /* ------------------------------------------------------------ DOM */
  const stage = el('div', 'game-stage'); stage.setAttribute('aria-hidden', 'true');
  const bg = el('canvas', 'game-stage__canvas'); stage.append(bg);
  const fgWrap = el('div', 'game-fg'); fgWrap.setAttribute('aria-hidden', 'true');
  const fg = el('canvas', 'game-fg__canvas'); fgWrap.append(fg);
  const ui = el('section', 'game-ui');
  ui.setAttribute('aria-label', `Mini-game: ${title}`);
  ui.tabIndex = -1;
  ui.innerHTML = `
    <p class="sr-only" id="game-help">Optional mini-game. Press Play, then use the left and right arrow keys (or A and D) to move and the up arrow, W or Space to jump. Bump the code blocks from below for coins and jump on the bugs to fix them. Press Escape to pause and get your keyboard back.</p>
    <div class="game-ui__bar">
      <button type="button" class="px-btn px-btn--gold game-btn game-btn--play" aria-describedby="game-help">
        <span class="game-btn__icon game-icon game-icon--play" aria-hidden="true"></span><span class="game-btn__label">PLAY</span><span class="sr-only"> ${title} mini-game</span>
      </button>
      <div class="game-hud" aria-hidden="true">
        <span class="game-hud__hearts"></span>
        <span class="game-hud__item"><i class="sprite sprite-coin"></i><b data-game-coins>0</b></span>
        <span class="game-hud__item game-hud__bugs" title="Bugs fixed"><i class="game-hud__bug"></i><b data-game-bugs>0</b></span>
      </div>
    </div>
    <div class="game-hint pixel-xs" aria-hidden="true"><span class="game-arrow game-arrow--left"></span><span class="game-arrow game-arrow--right"></span> / A D MOVE · <span class="game-arrow game-arrow--up"></span> / SPACE JUMP · ESC PAUSE</div>
    <div class="game-touch" aria-hidden="true">
      <div class="game-touch__pad">
        <button type="button" class="game-touch__btn" data-act="left" tabindex="-1" aria-label="Left"><span class="game-arrow game-arrow--left"></span></button>
        <button type="button" class="game-touch__btn" data-act="right" tabindex="-1" aria-label="Right"><span class="game-arrow game-arrow--right"></span></button>
      </div>
      <button type="button" class="game-touch__btn game-touch__btn--jump" data-act="jump" tabindex="-1">JUMP</button>
    </div>
    <div class="game-over" hidden>
      <p class="game-over__title">GAME OVER</p>
      <p class="game-over__text">The bugs won this round…</p>
      <button type="button" class="px-btn px-btn--rose game-btn game-btn--continue">CONTINUE? <span class="game-arrow game-arrow--right" aria-hidden="true"></span></button>
    </div>
    <p class="sr-only" aria-live="polite" data-game-live></p>`;
  const sky = document.querySelector('.sky');
  if (sky && sky.parentNode === document.body) sky.after(stage, fgWrap); else mount.prepend(stage, fgWrap);
  // Put the game UI just before the content (not after the footer) so keyboard users reach PLAY
  // right after the site nav. It stays a sibling of <main> so the play-mode scrim on <main> doesn't fade it.
  if (contentRoot.parentNode === mount) contentRoot.before(ui); else mount.append(ui);
  document.documentElement.classList.add('has-game');
  const playBtn = ui.querySelector('.game-btn--play');
  const playLabel = ui.querySelector('.game-btn__label');
  const playIcon = ui.querySelector('.game-btn__icon');
  const heartsEl = ui.querySelector('.game-hud__hearts');
  const coinsEl = ui.querySelector('[data-game-coins]');
  const bugsEl = ui.querySelector('[data-game-bugs]');
  const overEl = ui.querySelector('.game-over');
  const contBtn = ui.querySelector('.game-btn--continue');
  const live = ui.querySelector('[data-game-live]');
  const bctx = bg.getContext('2d');
  const fctx = fg.getContext('2d');

  /* ------------------------------------------------------------ state */
  const S = getSprites();
  const TL = getTiles();
  const scenery = createScenery();
  let level = buildLevel();
  let mobs = level.mobSpawns.map((s, i) => createMob(s, i));
  const player = { x: level.start.x, y: level.start.y, w: 10, h: 22, vx: 0, vy: 0, onGround: false, facing: 1, coyoteT: 0, bufferT: 0, invT: 0, hurtT: 0, animT: 0, hearts: MAX_HEARTS, safeX: level.start.x, deployT: 0 };
  let state = 'idle'; // idle | playing | paused | over
  let pausedReason = '';
  let hintTimer = 0;
  let fixed = Number(storage.get('game.fixed', 0)) || 0;
  const particles = []; // {type, x, y, vx, vy, t, life, text?, color?}
  let camX = 0, time = 0, drift = 0, acc = 0, last = 0, raf = 0, idleSkip = 0;
  let view = { vw: 0, vh: 0, dpr: 1, S: 2, k: 2, W: 0, H: 0, clipTop: 0, clipBottom: 0, horizon: 0, visible: false, playable: false };
  let usingTouch = matchMedia('(pointer: coarse)').matches;

  const input = createInput({
    isActive: () => state === 'playing' || state === 'over',
    onPause: () => { if (state === 'playing') pause('user', true); },
    allowFocus: (a) => a === ui,
    onAnyKey: () => { if (state === 'over') continueGame(); },
  });
  ui.querySelectorAll('.game-touch__btn').forEach((b) => input.bindTouch(b, b.dataset.act));

  /* ------------------------------------------------------------ layout */
  function measure() {
    const vw = document.documentElement.clientWidth || innerWidth, vh = innerHeight;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const sizeChanged = vw !== view.vw || vh !== view.vh || dpr !== view.dpr;
    if (sizeChanged) {
      const want = Math.min((vh * 0.42) / 128, vw / (vw < 640 ? 164 : 224));
      const kDev = Math.max(2, Math.round(want * dpr));       // integer device px per game px
      const Sc = Math.max(1.25, kDev / dpr);
      view.vw = vw; view.vh = vh; view.dpr = dpr; view.S = Sc; view.k = Sc * dpr;
      view.W = vw / Sc; view.H = vh / Sc;
      for (const c of [bg, fg]) { c.width = Math.round(vw * dpr); c.height = Math.round(vh * dpr); c.style.width = `${vw}px`; c.style.height = `${vh}px`; }
      for (const x of [bctx, fctx]) x.imageSmoothingEnabled = false;
    }
    const top = startAfter.getBoundingClientRect().bottom;
    const bottom = contentRoot.getBoundingClientRect().bottom;
    view.clipTop = clamp(Math.round(top), 0, vh);
    view.clipBottom = clamp(Math.round(bottom), 0, vh);
    const visH = view.clipBottom - view.clipTop;
    view.visible = visH > 2;
    view.playable = visH >= Math.min(vh * 0.38, 300);
    // on touch devices the pad sits on the ground strip, so lift the world above it while playing
    const lift = usingTouch && (state === 'playing' || state === 'over') ? 84 : 0;
    view.horizon = (view.clipBottom - lift) / view.S - 30; // logical y of the ground surface on screen
    const header = document.querySelector('.site-header');
    const hb = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
    const gameTop = `${Math.max(view.clipTop, hb)}px`;
    ui.style.setProperty('--game-top', gameTop);
    document.documentElement.style.setProperty('--game-top', gameTop);
    const clip = `inset(${view.clipTop}px 0 ${vh - view.clipBottom}px 0)`;
    stage.style.clipPath = clip; fgWrap.style.clipPath = clip; ui.style.clipPath = clip;
    ui.style.setProperty('--game-bottom', `${vh - view.clipBottom}px`);
    document.documentElement.style.setProperty('--game-bottom', `${vh - view.clipBottom}px`);
    const vis = view.visible ? 'visible' : 'hidden';
    if (stage.style.visibility !== vis) { stage.style.visibility = vis; fgWrap.style.visibility = vis; ui.style.visibility = vis; }
    return sizeChanged;
  }

  /* ------------------------------------------------------------ helpers */
  const offY = () => view.horizon - level.groundY;
  const toScreen = (wx, wy) => ({ x: (wx - camX) * view.S, y: (wy + offY()) * view.S });
  const say = (msg) => { live.textContent = ''; setTimeout(() => { live.textContent = msg; }, 30); };
  const pop = (text, x, y, color = '#FFFFFF', life = 0.9) => particles.push({ type: 'text', text, x, y, vy: -28, t: 0, life, color });

  function renderHud(s = getState()) {
    heartsEl.innerHTML = Array.from({ length: MAX_HEARTS }, (_, i) => `<i class="sprite sprite-heart${i < player.hearts ? '' : ' is-empty'}"></i>`).join('');
    coinsEl.textContent = s.coins;
    bugsEl.textContent = fixed;
  }
  const offHud = onChange((s) => { coinsEl.textContent = s.coins; });

  function setState(next) {
    state = next;
    document.documentElement.classList.toggle('game-is-playing', next === 'playing' || next === 'over');
    ui.classList.toggle('is-playing', next === 'playing');
    ui.classList.toggle('is-paused', next === 'paused');
    ui.classList.toggle('is-over', next === 'over');
    ui.classList.toggle('is-touch', usingTouch);
    document.documentElement.classList.toggle('game-touch-ui', usingTouch);
    fgWrap.classList.toggle('is-front', next === 'playing' || next === 'over');
    if (next === 'playing' || next === 'over') ui.classList.add('has-played');
    const on = next === 'playing';
    // plain button whose name says what it does (no aria-pressed: a toggle's name must not change)
    playLabel.textContent = on ? 'PAUSE' : next === 'paused' ? 'RESUME' : 'PLAY';
    playIcon.classList.toggle('game-icon--pause', on);
    playIcon.classList.toggle('game-icon--play', !on);
    // the page content is only a faint backdrop while playing: keep stray clicks off its buttons
    contentRoot.toggleAttribute('data-game-backdrop', next === 'playing' || next === 'over');
    overEl.hidden = next !== 'over';
    kick();
  }

  function play() {
    if (state === 'over') { continueGame(); return; }
    if (!view.playable) {
      // bring the play area into view first
      const r = startAfter.getBoundingClientRect();
      window.scrollBy({ top: r.bottom - innerHeight * 0.35, behavior: reduced ? 'auto' : 'smooth' });
    }
    setState('playing');
    pausedReason = '';
    last = 0;
    showHint();
    ui.focus({ preventScroll: true });
    playSound('powerup');
    awardOnce('game.first-play', { xp: 5, title: 'PLAYER 1 READY!', message: 'You started Bug Hunt. +5 XP' });
    say('Game started. Arrow keys to move, Space to jump, Escape to pause.');
  }
  // controls hint: shown for 9s after each start (timer-based, so reduced-motion users still see it)
  function showHint() {
    clearTimeout(hintTimer);
    ui.classList.remove('is-hint-done');
    hintTimer = setTimeout(() => ui.classList.add('is-hint-done'), 9000);
  }
  function pause(reason = 'user', focusButton = false) {
    if (state !== 'playing') return;
    pausedReason = reason;
    input.clear();
    setState('paused');
    if (focusButton) playBtn.focus({ preventScroll: true });
    if (reason === 'user' || reason === 'focus') say('Game paused. Your keyboard is back to normal.');
  }
  function toggle() { if (state === 'playing') pause('user', false); else play(); }

  function resetWorld() {
    level = buildLevel();
    mobs = level.mobSpawns.map((s, i) => createMob(s, i));
  }
  function respawnPlayer(x = level.start.x) {
    Object.assign(player, { x, y: level.groundY - player.h - 40, vx: 0, vy: 0, onGround: false, invT: 1.4, hurtT: 0, coyoteT: 0, bufferT: 0 });
  }
  function continueGame() {
    if (state !== 'over') return;
    player.hearts = MAX_HEARTS;
    resetWorld();
    respawnPlayer();
    player.invT = 1.2;
    renderHud();
    setState('playing');
    ui.focus({ preventScroll: true });
    say('Continue! Hearts restored.');
  }
  function gameOver() {
    setState('over');
    playSound('error');
    say('Game over. Press Continue to try again.');
    contBtn.focus({ preventScroll: true });
  }

  function hurt(fromX) {
    if (player.invT > 0) return;
    player.hearts -= 1;
    player.invT = 1.6; player.hurtT = 0.4;
    player.vx = (player.x + player.w / 2 < fromX ? -1 : 1) * 150; player.vy = -210;
    playSound('error');
    renderHud();
    if (player.hearts <= 0) gameOver();
    else say(`Ouch! ${player.hearts} heart${player.hearts === 1 ? '' : 's'} left.`);
  }

  function bumpBlock(b) {
    b.bumpT = 0.2;
    // anything standing on the block gets knocked out
    for (const m of mobs) if (mobStandsOn(m, b.tx, b.ty)) squash(m, true);
    if (b.used) { playSound('bump'); return; }
    b.used = true; b.respawnT = BLOCK_RESPAWN;
    const cx = b.tx * TILE + 4, cy = b.ty * TILE - 12;
    particles.push({ type: 'coin', x: cx, y: cy, vy: -230, t: 0, life: 0.55 });
    const p = toScreen(b.tx * TILE + 8, b.ty * TILE - 8);
    addCoins(1, p, { sound: true });
    playSound('bump');
  }

  function squash(m, fromBelow = false) {
    defeatMob(m);
    m.flipped = fromBelow;
    fixed += 1; storage.set('game.fixed', fixed);
    const d = m.def;
    pop(d.label, m.x + m.w / 2, m.y - 6, '#FFF6FB', 1.1);
    const p = toScreen(m.x + m.w / 2, m.y);
    addCoins(d.coins, p);
    addXP(d.xp, null, { silent: true });
    for (let i = 0; i < 6; i++) particles.push({ type: 'spark', x: m.x + m.w / 2, y: m.y + m.h / 2, vx: (Math.random() - 0.5) * 120, vy: -40 - Math.random() * 80, t: 0, life: 0.45, color: ['#FF4F9A', '#FFD84D', '#7CF2C4', '#B79CFF'][i % 4] });
    if (fixed === 1) awardOnce('game.first-bug', { xp: 10, title: 'FIRST BUG FIXED!', message: 'Squashed your first bug. +10 XP' });
    if (fixed === 25) awardOnce('game.bugs-25', { xp: 25, title: 'EXTERMINATOR', message: '25 bugs fixed! +25 XP' });
    renderHud();
  }

  function deploy() {
    player.deployT = 2.2;
    const p = toScreen(level.gate.x + level.gate.w / 2, level.gate.y);
    burst(p, { count: 40, spread: 220 });
    playSound('levelUp');
    pop('DEPLOYED!', level.gate.x + level.gate.w / 2, level.gate.y - 10, '#FFD84D', 1.6);
    addCoins(5, p);
    awardOnce('game.deploy', { xp: 25, title: 'SHIPPED TO PROD!', message: 'You reached the deploy terminal. +25 XP' });
    say('Deployed! Starting a new sprint.');
  }

  /* ------------------------------------------------------------ simulation */
  function update(dt) {
    time += dt;
    if (!reduced) drift += dt;
    const playing = state === 'playing';
    // timers: blocks, coins
    for (const b of level.blocks) {
      if (b.bumpT > 0) b.bumpT = Math.max(0, b.bumpT - dt);
      if (b.used && playing) { b.respawnT -= dt; if (b.respawnT <= 0) b.used = false; }
    }
    for (const c of level.coins) if (c.taken && playing) { c.respawnT -= dt; if (c.respawnT <= 0) c.taken = false; }
    // mobs
    const moveMobs = playing || !reduced;
    for (const m of mobs) {
      if (!moveMobs) continue;
      updateMob(m, dt, level);
      if (!m.alive && m.respawnT <= 0) {
        const sx = m.homeX - camX;
        if (sx < -32 || sx > view.W + 32 || !playing) resetMob(m); else m.respawnT = 1;
      }
    }

    if (playing) {
      if (player.deployT > 0) {
        player.deployT -= dt;
        player.vx = 0;
        if (player.deployT <= 0) { resetWorld(); respawnPlayer(); player.invT = 0.6; }
      } else {
        const inp = input.read();
        const prevBottom = player.y + player.h;
        const r = stepPlayer(player, inp, dt, level);
        if (r.jumped) playSound('jump');
        if (r.landed) for (let i = 0; i < 4; i++) particles.push({ type: 'dust', x: player.x + player.w / 2, y: player.y + player.h, vx: (i - 1.5) * 30, vy: -10, t: 0, life: 0.3 });
        if (r.hitHead.length) {
          const h = primaryHeadHit(player, r.hitHead);
          const b = h && blockAt(level, h.tx, h.ty);
          if (b) bumpBlock(b); else playSound('bump');
        }
        if (player.onGround) {
          const tx = Math.floor((player.x + player.w / 2) / TILE);
          if (level.tileAt(tx - 1, GROUND_ROW) === T.GROUND && level.tileAt(tx + 1, GROUND_ROW) === T.GROUND && player.y + player.h === level.groundY) player.safeX = player.x;
        }
        // coins
        for (const c of level.coins) {
          if (c.taken || !overlaps(player, c)) continue;
          c.taken = true; c.respawnT = COIN_RESPAWN;
          addCoins(1, toScreen(c.x + 4, c.y + 4));
          for (let i = 0; i < 4; i++) particles.push({ type: 'spark', x: c.x + 4, y: c.y + 6, vx: (i - 1.5) * 40, vy: -60, t: 0, life: 0.35, color: '#FFF3B0' });
        }
        // mobs
        for (const m of mobs) {
          if (!m.alive) continue;
          const res = playerVsMob(player, prevBottom, m);
          if (res === 'stomp') {
            squash(m);
            player.vy = -(inp.jumpHeld ? PHYS.stompBounceHeld : PHYS.stompBounce);
            player.onGround = false;
          } else if (res === 'hurt') hurt(m.x + m.w / 2);
          if (state !== 'playing') break;
        }
        // pits
        if (player.y > level.heightPx + 24 && state === 'playing') {
          player.invT = 0; hurt(player.x);
          if (state === 'playing') { respawnPlayer(player.safeX); }
        }
        // deploy gate
        if (state === 'playing' && overlaps(player, level.gate)) deploy();
      }
      if (player.invT > 0) player.invT -= dt;
      if (player.hurtT > 0) player.hurtT -= dt;
    } else if (state === 'idle') {
      // stand still on the ground at the start
      player.vy = Math.min(player.vy + PHYS.gravityDown * dt, PHYS.maxFall);
      stepPlayer(player, { left: false, right: false, jumpHeld: false, jumpPressed: false }, dt, level);
    }
    player.animT += dt;

    // particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.t += dt;
      if (p.type === 'coin') { p.vy += 900 * dt; p.y += p.vy * dt; }
      else if (p.type === 'text') { p.y += p.vy * dt; p.vy *= 0.96; }
      else { p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt; p.vy += 300 * dt; }
      if (p.t >= p.life) particles.splice(i, 1);
    }

    // camera
    const lead = playing ? player.facing * 24 : 0;
    const target = player.x + player.w / 2 - view.W * 0.45 + lead;
    const maxCam = Math.max(0, level.widthPx - view.W);
    const tgt = level.widthPx <= view.W ? (level.widthPx - view.W) / 2 : clamp(target, 0, maxCam);
    camX += (tgt - camX) * Math.min(1, dt * (playing ? 7 : 3));
    if (Math.abs(tgt - camX) < 0.01) camX = tgt;
  }

  /* ------------------------------------------------------------ rendering */
  const snap = (v) => Math.round(v * view.k) / view.k;

  function drawWorld(x) {
    const W = view.W, oy = offY();
    x.setTransform(view.k, 0, 0, view.k, 0, 0);
    x.clearRect(0, 0, W, view.H);
    x.save();
    x.translate(-snap(camX), snap(oy));
    const tx0 = Math.max(0, Math.floor(camX / TILE) - 1), tx1 = Math.min(level.cols - 1, Math.ceil((camX + W) / TILE) + 1);
    const bottomRows = Math.ceil((view.H - view.horizon) / TILE) + 1;

    // decor behind the action
    for (const d of level.decor) {
      const dx = d.tx * TILE;
      if (dx < tx0 * TILE - 48 || dx > (tx1 + 2) * TILE) continue;
      if (d.kind === 'tree') binaryTree(x, dx + 8, level.groundY, 1.4);
      else if (d.kind === 'semi') drawSemicolon(x, dx + 5, level.groundY);
      else if (d.kind === 'sign') drawSign(x, dx, level.groundY, d.text);
    }
    drawGate(x);

    // tiles
    for (let tx = tx0; tx <= tx1; tx++) {
      for (let ty = 0; ty < level.rows; ty++) {
        const t = level.tileAt(tx, ty);
        if (t === T.EMPTY || t === T.BLOCK) continue;
        const px = tx * TILE, py = ty * TILE;
        if (t === T.GROUND || t === T.BRICK) {
          const topExposed = level.tileAt(tx, ty - 1) !== t && level.tileAt(tx, ty - 1) !== T.BRICK && level.tileAt(tx, ty - 1) !== T.GROUND;
          const engraved = (tx * 7 + ty * 3) % 9 === 0;
          x.drawImage(topExposed ? (engraved ? TL.frostCode : TL.frost) : (engraved ? TL.brickCode : TL.brick), px, py);
        } else if (t === T.ONEWAY) {
          x.drawImage(TL.rainbow, px, py);
        }
      }
      // extend the ground below the level to the bottom of the screen
      if (level.tileAt(tx, level.rows - 1) === T.GROUND) for (let r = 0; r < bottomRows; r++) x.drawImage(TL.brick, tx * TILE, (level.rows + r) * TILE);
    }
    // blocks
    for (const b of level.blocks) {
      if (b.tx < tx0 || b.tx > tx1) continue;
      const lift = b.bumpT > 0 ? Math.sin((1 - b.bumpT / 0.2) * Math.PI) * 5 : 0;
      x.drawImage(b.used ? TL.used : TL.block[b.kind], b.tx * TILE, snap(b.ty * TILE - lift));
    }
    // coins
    for (const c of level.coins) {
      if (c.taken || c.x < camX - 16 || c.x > camX + W + 16) continue;
      const ph = reduced && state !== 'playing' ? 0 : time * 3 + c.phase * 6.28;
      const sx = [1, 0.7, 0.35, 0.7][Math.floor(((ph % 6.283) + 6.283) % 6.283 / 1.571)];
      const cw = Math.max(2, Math.round(8 * sx));
      x.drawImage(S.coin, snap(c.x + (8 - cw) / 2), snap(c.y + (reduced ? 0 : Math.sin(time * 2 + c.phase * 6) * 1)), cw, 12);
    }
    // mobs
    for (const m of mobs) {
      if (m.x < camX - 24 || m.x > camX + W + 24) continue;
      if (!m.alive && m.deadT <= 0) continue;
      const frames = S.mobs[m.type];
      const fr = frames[Math.floor(m.t * (m.type === 'spaghetti' ? 4 : 6)) % frames.length];
      const dx = snap(m.x + m.w / 2 - 8);
      let dy = snap(m.y + m.h - 16 + (m.type === 'bug' ? 3 : m.type === 'spaghetti' ? 3 : m.type === 'merge' ? 3 : 3));
      x.save();
      if (!m.alive) {
        x.globalAlpha = Math.min(1, m.deadT / 0.25);
        x.translate(dx + 8, m.y + m.h + 3);
        if (m.flipped) { x.scale(1, -1); x.drawImage(fr, -8, 0, 16, 16); }
        else x.drawImage(fr, -8, -6, 16, 6);
      } else {
        const flip = m.type === 'bug' && m.dir > 0;
        let sy = 1;
        if (m.type === 'merge') sy = m.onGround ? 1 - Math.max(0, 0.35 - m.hopT) * 0.6 : 1.08;
        x.translate(dx + 8, dy + 16);
        x.scale(flip ? -1 : 1, sy);
        x.drawImage(fr, -8, -16);
      }
      x.restore();
    }
    // player
    drawPlayer(x);
    // particles
    for (const p of particles) {
      if (p.type === 'coin') {
        const sx = [1, 0.35][Math.floor(p.t * 16) % 2];
        x.drawImage(S.coin, snap(p.x + (8 - 8 * sx) / 2), snap(p.y), Math.max(2, 8 * sx), 12);
      } else if (p.type === 'spark' || p.type === 'dust') {
        x.globalAlpha = 1 - p.t / p.life;
        x.fillStyle = p.type === 'dust' ? '#FFF6FB' : p.color;
        x.fillRect(snap(p.x), snap(p.y), p.type === 'dust' ? 2 : 2, 2);
        x.globalAlpha = 1;
      }
    }
    for (const p of particles) if (p.type === 'text') drawText(x, p.text, p.x, p.y, { color: p.color, alpha: 1 - Math.max(0, (p.t - p.life * 0.6) / (p.life * 0.4)) });

    // idle prompt bubble over the player
    if (state === 'idle' || state === 'paused') {
      const bob = reduced ? 0 : Math.round(Math.sin(time * 3) * 1.5);
      drawBubble(x, player.x + player.w / 2, player.y - 8 + bob, state === 'paused' ? 'PAUSED' : 'PLAY?');
    }
    x.restore();
  }

  function drawPlayer(x) {
    const P = S.player;
    if (player.invT > 0 && state === 'playing' && Math.floor(player.invT * 12) % 2 === 0) return;
    let img;
    if (player.hurtT > 0 || state === 'over') img = P.hurt;
    else if (!player.onGround) img = P.jump;
    else if (Math.abs(player.vx) > 8) img = P.walk[Math.floor(player.animT * 10) % 4];
    else img = P.idle[(player.animT % 3.2) > 3.05 ? 1 : 0];
    const bob = player.onGround && Math.abs(player.vx) > 8 && Math.floor(player.animT * 10) % 2 === 1 ? -1 : 0;
    const dx = snap(player.x - 3), dy = snap(player.y - 2 + bob);
    x.save();
    if (player.facing < 0) { x.translate(dx + 16, dy); x.scale(-1, 1); x.drawImage(img, 0, 0); }
    else x.drawImage(img, dx, dy);
    x.restore();
  }

  function drawText(x, text, cx, cy, { color = '#FFFFFF', size = 6, alpha = 1 } = {}) {
    x.save();
    x.globalAlpha = Math.max(0, alpha);
    x.font = `${size}px ${FONT}`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = '#3A1240';
    for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) x.fillText(text, cx + ox * 0.75, cy + oy * 0.75);
    x.fillStyle = color; x.fillText(text, cx, cy);
    x.restore();
  }

  function drawBubble(x, cx, by, text) {
    x.save();
    x.font = `5px ${FONT}`;
    const w = Math.ceil(x.measureText(text).width) + 8, h = 11;
    const bx = Math.round(cx - w / 2), byy = Math.round(by - h - 3);
    x.fillStyle = '#3A1240'; x.fillRect(bx - 1, byy, w + 2, h); x.fillRect(bx, byy - 1, w, h + 2);
    x.fillStyle = '#FFF6FB'; x.fillRect(bx, byy, w, h);
    x.fillStyle = '#3A1240'; x.fillRect(Math.round(cx) - 2, byy + h + 1, 4, 1); x.fillRect(Math.round(cx) - 1, byy + h + 2, 2, 1);
    x.fillStyle = '#FFF6FB'; x.fillRect(Math.round(cx) - 2, byy + h, 4, 1);
    x.fillStyle = '#C2185B'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text, cx, byy + h / 2 + 0.5);
    x.restore();
  }

  function drawSemicolon(x, px, gy) {
    // a ";" flower: pink dot head, mint stem-comma
    x.fillStyle = '#3A1240'; x.fillRect(px - 1, gy - 13, 5, 5); x.fillRect(px - 1, gy - 7, 5, 5); x.fillRect(px, gy - 2, 3, 2);
    x.fillStyle = '#FF4F9A'; x.fillRect(px, gy - 12, 3, 3);
    x.fillStyle = '#7CF2C4'; x.fillRect(px, gy - 6, 3, 3); x.fillRect(px + 1, gy - 3, 1, 2);
    x.fillStyle = '#FFFFFF'; x.fillRect(px, gy - 12, 1, 1);
  }

  function drawSign(x, px, gy, text) {
    x.save();
    x.font = `5px ${FONT}`;
    const w = Math.max(28, Math.ceil(x.measureText(text).width) + 8);
    const top = gy - 30;
    x.fillStyle = '#3A1240'; x.fillRect(px + w / 2 - 2, top + 12, 4, 18);
    x.fillStyle = '#9C4A8F'; x.fillRect(px + w / 2 - 1, top + 12, 2, 18);
    x.fillStyle = '#3A1240'; x.fillRect(px - 1, top - 1, w + 2, 15);
    x.fillStyle = '#2A0C30'; x.fillRect(px, top, w, 13);
    x.fillStyle = '#FF4F9A'; x.fillRect(px, top, w, 2);
    x.fillStyle = '#7CF2C4'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text, px + w / 2, top + 8);
    x.restore();
  }

  function drawGate(x) {
    const g = level.gate, gx = g.x, gy = level.groundY;
    if (gx > camX + view.W + 16 || gx + 64 < camX) return;
    // a big pink terminal on a little stand: the "deploy" machine
    const w = 48, h = 38, top = gy - h - 8;
    x.fillStyle = '#3A1240'; x.fillRect(gx + 18, gy - 9, 12, 9); x.fillRect(gx + 10, gy - 2, 28, 2);
    x.fillStyle = '#3A1240'; x.fillRect(gx - 1, top - 1, w + 2, h + 2);
    x.fillStyle = '#FF4F9A'; x.fillRect(gx, top, w, h);
    x.fillStyle = '#FF8CC0'; x.fillRect(gx, top, w, 2);
    x.fillStyle = '#2A0C30'; x.fillRect(gx + 4, top + 5, w - 8, h - 12);
    x.save(); x.font = `5px ${FONT}`; x.textAlign = 'left'; x.textBaseline = 'top';
    x.fillStyle = '#7CF2C4'; x.fillText('$ git', gx + 6, top + 8);
    x.fillText('push', gx + 6, top + 15);
    if (Math.floor(time * 2) % 2 === 0 || reduced) x.fillRect(gx + 30, top + 15, 4, 5);
    x.fillStyle = '#FFD84D'; x.fillText('DEPLOY', gx + 6, top + 24);
    x.restore();
    // flashing rainbow lights on top
    ['#FF4F9A', '#FFD84D', '#7CF2C4', '#7FD1FF', '#B79CFF'].forEach((c, i) => {
      const on = reduced || Math.floor(time * 6 + i) % 5 !== 0;
      x.fillStyle = on ? c : '#6A3A72'; x.fillRect(gx + 6 + i * 8, top - 4, 4, 3);
    });
  }

  function render() {
    bctx.setTransform(view.k, 0, 0, view.k, 0, 0);
    const scrollPar = reduced ? 0 : clamp((view.clipTop / view.S) * 0.06, 0, 30);
    scenery.draw(bctx, { W: view.W, H: view.H, camX, horizon: view.horizon, t: time, drift, par: scrollPar, k: view.k, motion: !reduced });
    drawWorld(fctx);
  }

  /* ------------------------------------------------------------ loop */
  function frame(now) {
    raf = 0;
    measure();
    if (!view.visible) { if (state === 'playing') pause('offscreen'); last = 0; return; }
    if (state === 'playing' && !view.playable) pause('offscreen');
    else if (state === 'paused' && pausedReason === 'offscreen' && view.playable && !document.hidden) { setState('playing'); pausedReason = ''; }

    const animate = state === 'playing' || !reduced;
    if (animate) {
      // idle attract mode renders at ~30fps to save battery
      if (state !== 'playing' && (idleSkip = (idleSkip + 1) % 2) === 1) { raf = requestAnimationFrame(frame); return; }
      const dtReal = last ? Math.min(0.1, (now - last) / 1000) : STEP;
      last = now;
      acc += dtReal;
      let n = 0;
      while (acc >= STEP && n < 6) { update(STEP); acc -= STEP; n++; }
      if (n === 6) acc = 0;
      render();
      raf = requestAnimationFrame(frame);
    } else {
      update(0); // settle camera etc. without motion
      render();
      last = 0;
    }
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  const onScroll = () => kick();
  const onResize = () => kick();
  const onVis = () => { if (document.hidden) pause('hidden'); else kick(); };
  const onPointer = (e) => { if (e.pointerType === 'touch' && !usingTouch) { usingTouch = true; ui.classList.add('is-touch'); } };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pointerdown', onPointer, { passive: true });
  // focus moved onto a page link/button (Tab, click): keys now belong to it, so pause instead of
  // leaving a "playing" game that silently ignores the keyboard
  const onFocusIn = (e) => {
    if (state !== 'playing' || ui.contains(e.target) || !(e.target instanceof Element)) return;
    if (e.target.matches('a[href], button, input, select, textarea, summary, [contenteditable], [tabindex]:not([tabindex="-1"])')) pause('focus');
  };
  document.addEventListener('focusin', onFocusIn);
  playBtn.addEventListener('click', toggle);
  contBtn.addEventListener('click', continueGame);
  // tapping the PLAY button with a finger should reveal the touch pad
  playBtn.addEventListener('pointerdown', onPointer);

  // fonts load async — repaint once they are ready so canvas text uses the pixel font
  document.fonts?.ready?.then(() => kick());

  // settle the player onto the ground before the first paint
  for (let i = 0; i < 30; i++) update(STEP);
  camX = clamp(player.x - view.W * 0.3, 0, level.widthPx);
  measure();
  renderHud();
  setState('idle');

  const api = {
    play, pause: () => pause('user', false), toggle,
    get state() { return state; },
    destroy() {
      cancelAnimationFrame(raf);
      input.destroy(); offHud();
      window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('focusin', onFocusIn); clearTimeout(hintTimer);
      contentRoot.removeAttribute('data-game-backdrop'); document.documentElement.classList.remove('has-game', 'game-is-playing', 'game-touch-ui');
      stage.remove(); fgWrap.remove(); ui.remove();
      document.documentElement.classList.remove('game-is-playing', 'game-touch-ui');
    },
    /** Internals for automated tests / debugging. */
    debug: {
      get player() { return player; }, get level() { return level; }, get mobs() { return mobs; },
      get view() { return view; }, get fixed() { return fixed; }, get camX() { return camX; },
      input, update, render, siteUrl,
    },
  };
  return api;
}

function el(tag, cls) { const e = document.createElement(tag); e.className = cls; return e; }
