/**
 * physics.js — pure platformer physics (no DOM). Units: logical pixels & seconds.
 *
 * A "body" is { x, y, w, h, vx, vy, onGround }. A "level" exposes:
 *   level.tileAt(tx, ty) -> tile code (see TILE_* in level.js)
 * Solid tiles block on every side; one-way tiles only block a body falling onto their top.
 */
import { T, isSolidTile } from './level.js';

export const TILE = 16;

/** Tuned for a light, forgiving feel (≈3.4 tiles full jump, ≈1.3 tiles short hop). */
export const PHYS = {
  maxRun: 118,          // px/s
  accelGround: 1050,    // px/s² when pushing on ground
  accelAir: 720,        // px/s² when pushing in the air
  turnBoost: 1.9,       // extra accel multiplier when reversing direction
  friction: 1500,       // px/s² deceleration on ground with no input
  airDrag: 260,         // px/s² deceleration in air with no input
  jumpV: 335,           // initial jump velocity (px/s, upwards)
  gravityUp: 1000,      // gravity while rising with jump held
  gravityCut: 2600,     // gravity while rising after jump released (variable height)
  gravityDown: 1750,    // gravity while falling
  maxFall: 460,
  coyote: 0.085,        // s after leaving a ledge where jump is still allowed
  jumpBuffer: 0.13,     // s a jump press is remembered before landing
  stompBounce: 250,     // bounce after stomping (more if jump held)
  stompBounceHeld: 340,
};

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const approach = (v, target, delta) => (v < target ? Math.min(v + delta, target) : Math.max(v - delta, target));

/** Axis-aligned overlap test. */
export function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Move a body by its velocity for dt and resolve collisions against the tile grid.
 * Returns { hitHead: Array<{tx,ty}>, landed: boolean, hitWall: -1|0|1 }.
 * @param {{x:number,y:number,w:number,h:number,vx:number,vy:number,onGround?:boolean}} b
 * @param {number} dt
 * @param {{tileAt:(tx:number,ty:number)=>number, widthPx:number}} level
 * @param {{oneWay?:boolean}} [opts] oneWay=false makes the body ignore one-way platforms
 */
export function moveBody(b, dt, level, opts = {}) {
  const res = { hitHead: [], landed: false, hitWall: 0 };
  const useOneWay = opts.oneWay !== false;
  const wasOnGround = !!b.onGround;

  // ---- X axis ----
  b.x += b.vx * dt;
  if (b.x < 0) { b.x = 0; if (b.vx < 0) { b.vx = 0; res.hitWall = -1; } }
  const maxX = level.widthPx - b.w;
  if (b.x > maxX) { b.x = maxX; if (b.vx > 0) { b.vx = 0; res.hitWall = 1; } }
  {
    const ty0 = Math.floor(b.y / TILE), ty1 = Math.floor((b.y + b.h - 0.001) / TILE);
    if (b.vx > 0) {
      const tx = Math.floor((b.x + b.w - 0.001) / TILE);
      for (let ty = ty0; ty <= ty1; ty++) if (isSolidTile(level.tileAt(tx, ty))) { b.x = tx * TILE - b.w; b.vx = 0; res.hitWall = 1; break; }
    } else if (b.vx < 0) {
      const tx = Math.floor(b.x / TILE);
      for (let ty = ty0; ty <= ty1; ty++) if (isSolidTile(level.tileAt(tx, ty))) { b.x = (tx + 1) * TILE; b.vx = 0; res.hitWall = -1; break; }
    }
  }

  // ---- Y axis ----
  const prevBottom = b.y + b.h;
  b.y += b.vy * dt;
  b.onGround = false;
  const tx0 = Math.floor(b.x / TILE), tx1 = Math.floor((b.x + b.w - 0.001) / TILE);
  if (b.vy >= 0) {
    const ty = Math.floor((b.y + b.h) / TILE);
    // probe one pixel below as well so a resting body stays grounded
    for (let tx = tx0; tx <= tx1; tx++) {
      const t = level.tileAt(tx, ty);
      const top = ty * TILE;
      const solid = isSolidTile(t);
      const oneWay = useOneWay && t === T.ONEWAY && prevBottom <= top + 0.5;
      if ((solid || oneWay) && b.y + b.h >= top) {
        b.y = top - b.h; b.vy = 0; b.onGround = true;
        if (!wasOnGround) res.landed = true;
        break;
      }
    }
  } else {
    const ty = Math.floor(b.y / TILE);
    let hit = false;
    for (let tx = tx0; tx <= tx1; tx++) {
      if (isSolidTile(level.tileAt(tx, ty))) { hit = true; res.hitHead.push({ tx, ty }); }
    }
    if (hit) { b.y = (ty + 1) * TILE; b.vy = 0; }
  }
  return res;
}

/** The tile (of those hit by the head) with the largest horizontal overlap with the body. */
export function primaryHeadHit(b, hits) {
  let best = null, bestOv = -1;
  for (const h of hits) {
    const ov = Math.min(b.x + b.w, (h.tx + 1) * TILE) - Math.max(b.x, h.tx * TILE);
    if (ov > bestOv) { bestOv = ov; best = h; }
  }
  return best;
}

/**
 * Player controller step (pure). Mutates p; returns the moveBody result plus {jumped}.
 * input: { left, right, jumpHeld, jumpPressed } (jumpPressed = edge this frame)
 * p carries timers: coyoteT, bufferT, and facing (1 | -1).
 */
export function stepPlayer(p, input, dt, level) {
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const accel = p.onGround ? PHYS.accelGround : PHYS.accelAir;
  if (dir !== 0) {
    const reversing = Math.sign(p.vx) === -dir && p.vx !== 0;
    p.vx = approach(p.vx, dir * PHYS.maxRun, accel * (reversing ? PHYS.turnBoost : 1) * dt);
    p.facing = dir;
  } else {
    p.vx = approach(p.vx, 0, (p.onGround ? PHYS.friction : PHYS.airDrag) * dt);
  }

  // timers
  p.coyoteT = p.onGround ? PHYS.coyote : Math.max(0, (p.coyoteT || 0) - dt);
  p.bufferT = input.jumpPressed ? PHYS.jumpBuffer : Math.max(0, (p.bufferT || 0) - dt);

  let jumped = false;
  if (p.bufferT > 0 && p.coyoteT > 0) {
    p.vy = -PHYS.jumpV; p.onGround = false; p.coyoteT = 0; p.bufferT = 0; jumped = true;
  }

  // gravity (variable jump height)
  const g = p.vy < 0 ? (input.jumpHeld ? PHYS.gravityUp : PHYS.gravityCut) : PHYS.gravityDown;
  p.vy = Math.min(p.vy + g * dt, PHYS.maxFall);

  const res = moveBody(p, dt, level);
  return { ...res, jumped };
}

/**
 * Decide the outcome of the player touching a mob.
 * @param {{x,y,w,h,vy}} p player
 * @param {number} prevBottom player's bottom edge before this step
 * @param {{x,y,w,h}} m mob
 * @returns {'stomp'|'hurt'|null}
 */
export function playerVsMob(p, prevBottom, m) {
  if (!overlaps(p, m)) return null;
  const falling = p.vy > 0;
  // generous: the player's feet were above the mob's upper third last step
  if (falling && prevBottom <= m.y + Math.max(6, m.h * 0.45)) return 'stomp';
  return 'hurt';
}
