/**
 * scenery.js — parallax background for the pink programmer world (canvas, no deps).
 *
 * Layers, back to front:
 *   sky gradient + striped retro sun + twinkling sparkles
 *   faint rainbow arc
 *   distant server-rack skyline with blinking status LEDs
 *   puffy pixel clouds and "{ curly-brace }" clouds (slow drift)
 *   frosted pink mountains, some wearing a terminal window with a blinking cursor
 *   rolling candy hills dotted with little "binary trees" and heart flowers
 * Each layer is pre-rendered once into a repeating strip canvas; only LEDs, cursors and
 * sparkles are drawn per frame.
 */

const STRIP = 768; // logical px; every layer repeats horizontally with this period

function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** A boolean mask helper with an outline/shade painter, for blobby pixel shapes. */
function maskPainter(w, h) {
  const m = new Uint8Array(w * h);
  const api = {
    w, h, m,
    set(x, y) { if (x >= 0 && y >= 0 && x < w && y < h) m[y * w + x] = 1; },
    get(x, y) { return x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1; },
    circle(cx, cy, r) { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) { const dx = x + 0.5 - cx, dy = y + 0.5 - cy; if (dx * dx + dy * dy <= r * r) api.set(x, y); } },
    rect(x0, y0, rw, rh) { for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) api.set(x, y); },
    /** paint: outline colour on edge pixels, `fill` inside, `shade` for the lowest `shadeRows` rows of each column, `light` on the top inner edge */
    paint(ctx, ox, oy, { fill, outline, shade, shadeRows = 2, light }) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!api.get(x, y)) continue;
        const edge = !api.get(x - 1, y) || !api.get(x + 1, y) || !api.get(x, y - 1) || !api.get(x, y + 1);
        let col = fill;
        if (edge && outline) col = outline;
        else if (shade && !api.get(x, y + shadeRows)) col = shade;
        else if (light && !api.get(x, y - 2)) col = light;
        ctx.fillStyle = col; ctx.fillRect(ox + x, oy + y, 1, 1);
      }
    },
  };
  return api;
}

/* ---------------------------------------------------------------- layer builders */
function buildTowers() {
  const H = 150, c = canvas(STRIP, H), x = c.getContext('2d');
  const r = rng(7); const leds = [];
  let px = 4;
  while (px < STRIP - 30) {
    const w = 18 + Math.floor(r() * 4) * 4, h = 44 + Math.floor(r() * 22) * 4;
    const top = H - h;
    x.fillStyle = '#D8C3FA'; x.fillRect(px, top, w, h);
    x.fillStyle = '#EADFFF'; x.fillRect(px + 2, top + 2, w - 4, h - 2);
    // rack units
    for (let y = top + 6; y < H - 2; y += 6) {
      x.fillStyle = '#DCCBFB'; x.fillRect(px + 3, y, w - 6, 1);
      if (r() < 0.75) leds.push({ x: px + 4 + Math.floor(r() * (w - 10)), y: y + 2, c: ['#7CF2C4', '#FF4F9A', '#FFD84D', '#7FD1FF'][Math.floor(r() * 4)], p: r() * 3, s: 0.8 + r() * 2.2 });
      x.fillStyle = '#CFB7F6'; x.fillRect(px + w - 6, y + 2, 2, 2);
    }
    // antenna
    if (r() < 0.5) { x.fillStyle = '#CDB5F5'; x.fillRect(px + (w >> 1), top - 8, 1, 8); leds.push({ x: px + (w >> 1) - 0.5, y: top - 10, w: 2, c: '#FF2E88', p: r() * 3, s: 0.6 }); }
    px += w + 2 + Math.floor(r() * 5) * 6;
  }
  return { c, leds, H };
}

function cloudMask(w, h, r, puffs) {
  const m = maskPainter(w, h);
  for (let i = 0; i < puffs; i++) {
    const t = puffs === 1 ? 0.5 : i / (puffs - 1);
    const rad = (h * 0.32) * (0.75 + 0.5 * Math.sin(Math.PI * t)) * (0.9 + r() * 0.2);
    m.circle(rad + 1 + t * (w - 2 * rad - 2), h - 3 - rad * 0.7, rad);
  }
  m.rect(3, h - 6, w - 6, 4); // flat bottom
  return m;
}

function buildClouds() {
  const H = 150, c = canvas(STRIP, H), x = c.getContext('2d');
  const r = rng(21);
  const items = [
    { x: 20, y: 18, w: 58, h: 26, brace: false },
    { x: 150, y: 64, w: 44, h: 20, brace: true },
    { x: 290, y: 8, w: 70, h: 30, brace: false },
    { x: 440, y: 84, w: 40, h: 18, brace: false },
    { x: 560, y: 30, w: 52, h: 22, brace: true },
    { x: 690, y: 100, w: 36, h: 16, brace: false },
  ];
  for (const it of items) {
    const m = cloudMask(it.w, it.h, r, Math.max(3, Math.round(it.w / 14)));
    m.paint(x, it.x, it.y, { fill: '#FFFFFF', outline: '#E3B8EA', shade: '#F6E3FF', shadeRows: 3 });
    if (it.brace) { // curly braces hugging the cloud
      const bh = it.h + 4, by = it.y - 2, col = '#B79CFF';
      const brace = (bx, dir) => { // dir 1 = "{", -1 = "}"
        x.fillStyle = col;
        const mid = by + (bh >> 1);
        x.fillRect(bx, by + 1, 2, mid - by - 1);
        x.fillRect(bx, mid + 1, 2, by + bh - mid - 2);
        x.fillRect(dir > 0 ? bx + 1 : bx - 2, by, 3, 2);
        x.fillRect(dir > 0 ? bx + 1 : bx - 2, by + bh - 2, 3, 2);
        x.fillRect(dir > 0 ? bx - 2 : bx + 2, mid - 1, 2, 2);
      };
      brace(it.x - 7, 1); brace(it.x + it.w + 5, -1);
    }
  }
  return { c, H };
}

function buildMountains() {
  const H = 130, c = canvas(STRIP, H), x = c.getContext('2d');
  const terms = [];
  const peaks = [
    { cx: 90, h: 104, w: 200, term: true },
    { cx: 250, h: 76, w: 170, term: false },
    { cx: 420, h: 118, w: 230, term: false },
    { cx: 600, h: 90, w: 210, term: true },
    { cx: 742, h: 70, w: 150, term: false },
  ];
  for (const pk of peaks) {
    for (const off of [0, -STRIP, STRIP]) { // wrap across the strip seam
      const m = maskPainter(pk.w, pk.h);
      for (let y = 0; y < pk.h; y++) {
        const half = Math.floor(((y + 4) / pk.h) * (pk.w / 2) / 4) * 4; // stepped slopes
        m.rect(Math.floor(pk.w / 2 - half), y, half * 2, 1);
      }
      const ox = pk.cx - pk.w / 2 + off;
      if (ox > STRIP || ox + pk.w < 0) continue;
      // body + right-side shade
      m.paint(x, ox, H - pk.h, { fill: '#F9C2E1', outline: '#E79BC8' });
      x.fillStyle = 'rgba(214, 110, 170, 0.18)';
      for (let y = 0; y < pk.h; y++) { const half = Math.floor(((y + 4) / pk.h) * (pk.w / 2) / 4) * 4; x.fillRect(ox + pk.w / 2, H - pk.h + y, Math.max(0, half - 1), 1); }
      // frosting cap with drips
      const cap = Math.floor(pk.h * 0.22);
      x.fillStyle = '#FFF6FB';
      for (let y = 1; y < cap; y++) { const half = Math.floor(((y + 4) / pk.h) * (pk.w / 2) / 4) * 4 - 1; x.fillRect(ox + pk.w / 2 - half, H - pk.h + y, half * 2, 1); }
      for (let i = -2; i <= 2; i++) { const dx = ox + pk.w / 2 + i * 7; x.fillRect(dx, H - pk.h + cap, 3, 2 + ((i + 3) % 3) * 2); }
      if (pk.term && off === 0) {
        const tw = 34, th = 22, tx = Math.round(pk.cx - tw / 2), ty = H - Math.round(pk.h * 0.55);
        x.fillStyle = '#3A1240'; x.fillRect(tx - 1, ty - 1, tw + 2, th + 2);
        x.fillStyle = '#FF4F9A'; x.fillRect(tx, ty, tw, 5);
        x.fillStyle = '#FFF6FB'; [2, 6, 10].forEach((d) => x.fillRect(tx + d, ty + 2, 2, 1));
        x.fillStyle = '#2A0C30'; x.fillRect(tx, ty + 5, tw, th - 5);
        // ">" prompt
        x.fillStyle = '#7CF2C4'; x.fillRect(tx + 3, ty + 9, 1, 1); x.fillRect(tx + 4, ty + 10, 1, 1); x.fillRect(tx + 5, ty + 11, 1, 1); x.fillRect(tx + 4, ty + 12, 1, 1); x.fillRect(tx + 3, ty + 13, 1, 1);
        x.fillStyle = '#B79CFF'; x.fillRect(tx + 8, ty + 11, 12, 1); x.fillStyle = '#FFA6D2'; x.fillRect(tx + 8, ty + 15, 8, 1); x.fillRect(tx + 18, ty + 15, 6, 1);
        terms.push({ x: tx + 22, y: ty + 9, w: 3, h: 5 });
      }
    }
  }
  return { c, H, terms };
}

export function binaryTree(x, bx, by, scale = 1, colors = ['#7CF2C4', '#FF4F9A', '#B79CFF']) {
  // an (upward-growing) binary tree: a trunk and three levels of round nodes
  const ink = '#6A3A72';
  x.fillStyle = ink; x.fillRect(bx, by - 8 * scale, 1, 8 * scale);
  const node = (nx, ny, col) => { x.fillStyle = ink; x.fillRect(nx - 2, ny - 1, 5, 3); x.fillRect(nx - 1, ny - 2, 3, 5); x.fillStyle = col; x.fillRect(nx - 1, ny - 1, 3, 3); };
  const line = (x0, y0, x1, y1) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); x.fillStyle = ink; for (let i = 0; i <= n; i++) x.fillRect(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), 1, 1); };
  const rY = by - 9 * scale;
  const l1 = [[bx - 5 * scale, rY - 6 * scale], [bx + 5 * scale, rY - 6 * scale]];
  const l2 = [[bx - 8 * scale, rY - 12 * scale], [bx - 2 * scale, rY - 13 * scale], [bx + 2 * scale, rY - 13 * scale], [bx + 8 * scale, rY - 12 * scale]];
  l1.forEach(([nx, ny]) => line(bx, rY, nx, ny));
  l2.forEach(([nx, ny], i) => line(l1[i >> 1][0], l1[i >> 1][1], nx, ny));
  node(bx, rY, colors[0]);
  l1.forEach(([nx, ny]) => node(nx, ny, colors[1]));
  l2.forEach(([nx, ny]) => node(nx, ny, colors[2]));
}

function buildHills() {
  const H = 74, c = canvas(STRIP, H), x = c.getContext('2d');
  const humps = [
    { cx: 60, r: 70, h: 40 }, { cx: 190, r: 90, h: 56 }, { cx: 330, r: 64, h: 34 },
    { cx: 470, r: 96, h: 60 }, { cx: 610, r: 70, h: 42 }, { cx: 730, r: 80, h: 48 },
  ];
  const m = maskPainter(STRIP, H);
  for (const hp of humps) for (const off of [0, -STRIP, STRIP]) {
    for (let px = -hp.r; px <= hp.r; px++) {
      const yy = Math.round(hp.h * Math.sqrt(Math.max(0, 1 - (px / hp.r) ** 2)));
      for (let y = H - yy; y < H; y++) m.set(hp.cx + off + px, y);
    }
  }
  m.rect(0, H - 8, STRIP, 8);
  // paint with wrap-aware edges (treat strip ends as continuous)
  for (let y = 0; y < H; y++) for (let px = 0; px < STRIP; px++) {
    if (!m.get(px, y)) continue;
    const g = (xx, yy) => m.get((xx + STRIP) % STRIP, yy);
    const edge = !g(px, y - 1) || !g(px - 1, y) || !g(px + 1, y);
    let col = '#FFB3D9';
    if (edge) col = '#F28DC2';
    else if (!g(px, y - 3)) col = '#FFD0E8';
    else if ((px + y) % 6 === 0 && y % 3 === 0) col = '#FBA5D0';
    x.fillStyle = col; x.fillRect(px, y, 1, 1);
  }
  // heart flowers and binary trees on the slopes
  const r = rng(99);
  const surf = (px) => { for (let y = 0; y < H; y++) if (m.get(px, y)) return y; return H; };
  for (let i = 0; i < 16; i++) {
    const fx = Math.floor(r() * (STRIP - 8)) + 4, fy = surf(fx) + 2;
    x.fillStyle = '#FF2E88'; x.fillRect(fx, fy, 1, 1); x.fillRect(fx + 2, fy, 1, 1); x.fillRect(fx, fy + 1, 3, 1); x.fillRect(fx + 1, fy + 2, 1, 1);
  }
  [[120, 1], [395, 1], [520, 1], [700, 1]].forEach(([tx, s]) => binaryTree(x, tx, surf(tx) + 2, s));
  return { c, H };
}

/* ---------------------------------------------------------------- public */
/**
 * Create the background renderer. Call draw() every frame.
 */
export function createScenery() {
  const towers = buildTowers();
  const clouds = buildClouds();
  const mountains = buildMountains();
  const hills = buildHills();
  const sparkles = Array.from({ length: 16 }, (_, i) => { const r = rng(300 + i); return { x: r() * STRIP, y: r(), p: r() * 4, s: 1.2 + r() * 1.6 }; });
  let skyGrad = null, skyH = 0;

  const tile = (ctx, img, ox, y, W, k) => { // repeat a strip across the view
    let sx = ((ox % STRIP) + STRIP) % STRIP;
    const start = -sx;
    for (let px = start; px < W; px += STRIP) ctx.drawImage(img, Math.round(px * k) / k, Math.round(y * k) / k);
  };
  const forEachRepeat = (ox, W, fn) => { const sx = ((ox % STRIP) + STRIP) % STRIP; for (let px = -sx; px < W; px += STRIP) fn(px); };

  /**
   * @param {CanvasRenderingContext2D} ctx  transform already scaled to logical px
   * @param {{W:number,H:number,camX:number,horizon:number,t:number,drift:number,par:number,k:number,motion:boolean}} v
   *   horizon — screen y of the ground surface; drift — seconds of cloud drift; par — page-scroll parallax px
   */
  function draw(ctx, v) {
    const { W, H, camX, horizon, t, k } = v;
    if (!skyGrad || skyH !== H) {
      skyGrad = ctx.createLinearGradient(0, 0, 0, horizon);
      skyGrad.addColorStop(0, '#FFD6EC'); skyGrad.addColorStop(0.55, '#F9D7F4'); skyGrad.addColorStop(1, '#E9D5FF');
      skyH = H;
    }
    ctx.fillStyle = skyGrad; ctx.fillRect(0, 0, W, H);

    // faint pixel grid like the site sky
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    const gx = -((camX * 0.02) % 32);
    for (let gxx = gx; gxx < W; gxx += 32) ctx.fillRect(Math.round(gxx), 0, 1, H);
    for (let gy = 0; gy < H; gy += 32) ctx.fillRect(0, gy, W, 1);

    // striped retro sun
    const sunX = W * 0.8 - camX * 0.02, sunY = Math.max(40, horizon - 170) + v.par * 0.2, R = 34;
    for (let y = -R; y <= R; y++) {
      if (y > 4 && (y % 6 === 0 || y % 6 === 1) ) continue; // scanline cuts on the lower half
      const half = Math.floor(Math.sqrt(R * R - y * y));
      const tt = (y + R) / (2 * R);
      ctx.fillStyle = tt < 0.5 ? '#FFF0F7' : tt < 0.75 ? '#FFE0A3' : '#FFC4A8';
      ctx.fillRect(Math.round(sunX - half), Math.round(sunY + y), half * 2, 1);
    }

    // sparkles
    const top = Math.max(10, horizon - 260);
    for (const s of sparkles) {
      const sx = ((s.x - camX * 0.04) % W + W) % W, sy = 8 + s.y * (horizon - 160 - 8);
      const ph = v.motion ? (Math.sin(t * s.s + s.p) + 1) / 2 : 0.6;
      if (sy < 4 || ph < 0.25) continue;
      ctx.fillStyle = ph > 0.7 ? '#FFFFFF' : '#FFF3B0';
      const n = ph > 0.7 ? 2 : 1;
      ctx.fillRect(Math.round(sx), Math.round(sy - n), 1, 2 * n + 1); ctx.fillRect(Math.round(sx - n), Math.round(sy), 2 * n + 1, 1);
    }
    void top;

    // faint rainbow arc
    ctx.globalAlpha = 0.28;
    const rcx = W * 0.25 - camX * 0.05, rcy = horizon - 20, cols = ['#FF4F9A', '#FF9F5A', '#FFD84D', '#7CF2C4', '#7FD1FF', '#B79CFF'];
    cols.forEach((c, i) => {
      const rr = 150 - i * 5;
      ctx.fillStyle = c;
      for (let a = 0; a <= 64; a++) { const ang = Math.PI + (a / 64) * Math.PI; ctx.fillRect(Math.round(rcx + Math.cos(ang) * rr), Math.round(rcy + Math.sin(ang) * rr), 6, 5); }
    });
    ctx.globalAlpha = 1;

    // server skyline
    const oxT = camX * 0.12, yT = horizon - towers.H - 26 + v.par * 0.5;
    tile(ctx, towers.c, oxT, yT, W, k);
    forEachRepeat(oxT, W, (px) => {
      for (const l of towers.leds) {
        const on = v.motion ? Math.sin(t * l.s * 2 + l.p * 3) > -0.2 : true;
        if (!on) continue;
        ctx.fillStyle = l.c; ctx.fillRect(Math.round((px + l.x) * k) / k, Math.round((yT + l.y) * k) / k, l.w || 2, 1);
      }
    });

    // clouds (drift)
    const oxC = camX * 0.2 + (v.motion ? v.drift * 6 : 0);
    tile(ctx, clouds.c, oxC, Math.max(4, horizon - 300) + v.par * 0.35, W, k);
    if (horizon > 330) tile(ctx, clouds.c, oxC * 0.7 + 300, horizon - 460 + v.par * 0.25, W, k);

    // mountains
    const oxM = camX * 0.3, yM = horizon - mountains.H - 6 + v.par * 0.8;
    tile(ctx, mountains.c, oxM, yM, W, k);
    const blink = !v.motion || Math.floor(t * 2) % 2 === 0;
    if (blink) forEachRepeat(oxM, W, (px) => { for (const tm of mountains.terms) { ctx.fillStyle = '#7CF2C4'; ctx.fillRect(Math.round((px + tm.x) * k) / k, Math.round((yM + tm.y) * k) / k, tm.w, tm.h); } });

    // hills
    tile(ctx, hills.c, camX * 0.55, horizon - hills.H + 2 + v.par, W, k);
  }
  return { draw };
}
