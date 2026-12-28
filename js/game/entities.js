/**
 * entities.js — programmer-themed mobs (pure logic, no DOM).
 *
 *   bug        — a little beetle that patrols and turns at ledges
 *   null       — a NULL ghost that floats in a lazy sine wave
 *   merge      — a two-headed MERGE CONFLICT slime that hops
 *   err404     — a 404 storm cloud that flies back and forth
 *   spaghetti  — a slow, wobbly spaghetti-code noodle monster
 */
import { moveBody, TILE } from './physics.js';
import { T, isSolidTile } from './level.js';

export const MOB_DEFS = {
  bug:       { w: 13, h: 10, speed: 30, kind: 'walker', label: 'BUG FIXED!', coins: 1, xp: 2 },
  null:      { w: 12, h: 13, speed: 22, kind: 'floater', label: 'NULL CHECKED!', coins: 1, xp: 2 },
  merge:     { w: 14, h: 10, speed: 42, kind: 'hopper', label: 'CONFLICT RESOLVED!', coins: 2, xp: 3 },
  err404:    { w: 14, h: 10, speed: 34, kind: 'flyer', label: 'PAGE FOUND!', coins: 2, xp: 3 },
  spaghetti: { w: 13, h: 11, speed: 18, kind: 'walker', label: 'REFACTORED!', coins: 2, xp: 3 },
};

export const MOB_RESPAWN = 14; // seconds

/** Create a mob from a level spawn tuple [type, tx, ty, minTx, maxTx]. */
export function createMob([type, tx, ty, minTx, maxTx], id = 0) {
  const d = MOB_DEFS[type];
  const x = tx * TILE + (TILE - d.w) / 2;
  const y = (ty + 1) * TILE - d.h;
  return {
    id, type, def: d, x, y, w: d.w, h: d.h, vx: -d.speed, vy: 0, onGround: false,
    homeX: x, homeY: y, minX: minTx * TILE, maxX: (maxTx + 1) * TILE - d.w,
    dir: -1, t: (id * 0.71) % 3, alive: true, deadT: 0, respawnT: 0, hopT: 0.6 + (id % 3) * 0.4,
  };
}

export function resetMob(m) {
  m.x = m.homeX; m.y = m.homeY; m.vx = -m.def.speed; m.vy = 0; m.dir = -1;
  m.alive = true; m.deadT = 0; m.respawnT = 0; m.onGround = false;
}

const groundAhead = (level, m) => {
  const footX = m.dir > 0 ? m.x + m.w + 1 : m.x - 1;
  const tx = Math.floor(footX / TILE), ty = Math.floor((m.y + m.h + 2) / TILE);
  const t = level.tileAt(tx, ty);
  return isSolidTile(t) || t === T.ONEWAY;
};

/** Kill a mob (stomped or bumped from below). */
export function defeatMob(m) {
  m.alive = false; m.deadT = 0.5; m.respawnT = MOB_RESPAWN; m.vx = 0;
}

/**
 * Advance one mob. `paused` freezes movement (used for reduced-motion idle).
 * @returns {boolean} true if the mob is currently harmful/stompable
 */
export function updateMob(m, dt, level) {
  m.t += dt;
  if (!m.alive) {
    if (m.deadT > 0) m.deadT = Math.max(0, m.deadT - dt);
    m.respawnT -= dt;
    return false;
  }
  const d = m.def;
  switch (d.kind) {
    case 'walker': {
      m.vx = m.dir * d.speed;
      m.vy = Math.min(m.vy + 1600 * dt, 400);
      const r = moveBody(m, dt, level);
      if (r.hitWall || (m.onGround && !groundAhead(level, m)) || m.x <= m.minX || m.x >= m.maxX) {
        m.dir = r.hitWall ? -r.hitWall : (m.x <= m.minX ? 1 : m.x >= m.maxX ? -1 : -m.dir);
      }
      if (m.y > level.heightPx + 32) { resetMob(m); }
      break;
    }
    case 'hopper': {
      m.vy = Math.min(m.vy + 1500 * dt, 400);
      if (m.onGround) {
        m.vx = 0;
        m.hopT -= dt;
        if (m.hopT <= 0) {
          if (!groundAhead(level, m) || m.x <= m.minX || m.x >= m.maxX) m.dir = -m.dir;
          m.vy = -240; m.vx = m.dir * d.speed; m.hopT = 1.25; m.onGround = false;
        }
      }
      const r = moveBody(m, dt, level);
      if (r.hitWall) m.dir = -r.hitWall;
      if (m.x < m.minX) { m.x = m.minX; m.dir = 1; }
      if (m.x > m.maxX) { m.x = m.maxX; m.dir = -1; }
      if (m.y > level.heightPx + 32) resetMob(m);
      break;
    }
    case 'floater': {
      m.x += m.dir * d.speed * dt;
      if (m.x <= m.minX) { m.x = m.minX; m.dir = 1; }
      if (m.x >= m.maxX) { m.x = m.maxX; m.dir = -1; }
      m.y = m.homeY + Math.sin(m.t * 2.2) * 9;
      m.vx = m.dir * d.speed;
      break;
    }
    case 'flyer': {
      m.x += m.dir * d.speed * dt;
      if (m.x <= m.minX) { m.x = m.minX; m.dir = 1; }
      if (m.x >= m.maxX) { m.x = m.maxX; m.dir = -1; }
      m.y = m.homeY + Math.sin(m.t * 1.4) * 14;
      m.vx = m.dir * d.speed;
      break;
    }
    default: break;
  }
  return true;
}

/** Is a mob standing on top of tile (tx, ty)? (for bumping blocks under enemies) */
export function mobStandsOn(m, tx, ty) {
  if (!m.alive) return false;
  const top = ty * TILE;
  return Math.abs(m.y + m.h - top) < 3 && m.x + m.w > tx * TILE && m.x < (tx + 1) * TILE;
}
