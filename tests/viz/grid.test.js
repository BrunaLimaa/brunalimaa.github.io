import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutGrid, triangles, cellAt, divergingMix, arrowPoints, wedgeLabelPos, DIRS } from '../../cs/lib/viz/grid.js';
import { mulberry32, randInt } from '../helpers/prng.js';

const polyArea = (pts) => Math.abs(pts.reduce((t, [x1, y1], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return t + x1 * y2 - x2 * y1; }, 0)) / 2;

function checkLayout(opts) {
  const lay = layoutGrid(opts);
  const { rows, cols, width, height } = opts;
  assert.equal(lay.cells.length, rows * cols);
  assert.ok(lay.size >= 18 && lay.size <= 112, 'cell size within bounds');
  // cells are squares on a regular lattice, row-major indices
  for (const c of lay.cells) {
    assert.equal(c.s, c.r * cols + c.c);
    assert.equal(c.x, lay.ox + c.c * lay.size);
    assert.equal(c.y, lay.oy + c.r * lay.size);
    assert.equal(c.size, lay.size);
  }
  // no overlaps: distinct lattice positions at least `size` apart
  const keys = new Set(lay.cells.map((c) => `${c.x},${c.y}`));
  assert.equal(keys.size, lay.cells.length);
  // the grid plus its label gutter fits inside the reported canvas
  assert.ok(lay.ox - lay.gutter >= 0 && lay.oy - lay.gutter >= 0);
  assert.ok(lay.ox + lay.gridW <= lay.width && lay.oy + lay.gridH <= lay.height);
  // when the minimum cell size is not the binding constraint, the canvas is not enlarged
  if (lay.size > 18) { assert.equal(lay.width, Math.max(width, lay.ox + lay.gridW + 12)); assert.ok(lay.ox + lay.gridW <= width); assert.ok(lay.oy + lay.gridH <= height); }
  // cellAt inverts the layout at every cell centre and is -1 outside
  for (const c of lay.cells) assert.equal(cellAt(lay, c.x + c.size / 2, c.y + c.size / 2), c.s);
  assert.equal(cellAt(lay, lay.ox - 1, lay.oy + 1), -1);
  assert.equal(cellAt(lay, lay.ox + lay.gridW + 1, lay.oy + 1), -1);
  return lay;
}

test('the 4×3 world at phone and desktop widths', () => {
  const phone = checkLayout({ rows: 3, cols: 4, width: 330, height: 300, gutter: 14 });
  assert.ok(phone.size >= 60, 'readable cells on a 360px phone');
  const desk = checkLayout({ rows: 3, cols: 4, width: 900, height: 420 });
  assert.equal(desk.size, 112, 'capped at the maximum cell size');
  // centred horizontally (within rounding), gutter included
  assert.ok(Math.abs((desk.ox - desk.gutter) - (900 - desk.ox - desk.gridW)) <= 1);
});

test('the 12×4 cliff fits a 360px phone', () => {
  const lay = checkLayout({ rows: 4, cols: 12, width: 330, height: 200, gutter: 14 });
  assert.ok(lay.size >= 20);
  assert.ok(lay.ox + lay.gridW <= 330);
});

test('random sizes: no overlaps, inside the canvas, cellAt consistent', () => {
  const rng = mulberry32(99);
  for (let i = 0; i < 300; i++) checkLayout({ rows: randInt(rng, 1, 14), cols: randInt(rng, 1, 14), width: randInt(rng, 200, 1400), height: randInt(rng, 150, 900) });
});

test('tiny canvases clamp to the minimum cell size and grow the canvas', () => {
  const lay = layoutGrid({ rows: 14, cols: 14, width: 100, height: 100 });
  assert.equal(lay.size, 18);
  assert.ok(lay.width >= lay.ox + lay.gridW && lay.height >= lay.oy + lay.gridH);
});

test('the four wedges partition the cell and meet at its centre', () => {
  const cell = { x: 10, y: 20, size: 80 };
  const ws = triangles(cell);
  assert.equal(ws.length, 4);
  const total = ws.reduce((t, w) => t + polyArea(w), 0);
  assert.ok(Math.abs(total - 80 * 80) < 1e-9);
  for (const w of ws) { assert.deepEqual(w[2], [50, 60]); assert.ok(Math.abs(polyArea(w) - 1600) < 1e-9); }
  // wedge d lies on the side its direction points to
  ws.forEach((w, d) => {
    const cx = (w[0][0] + w[1][0] + w[2][0]) / 3 - 50, cy = (w[0][1] + w[1][1] + w[2][1]) / 3 - 60;
    const [dx, dy] = DIRS[d];
    assert.ok(cx * dx + cy * dy > 0, `wedge ${d} faces its direction`);
    const [lx, ly] = wedgeLabelPos(cell, d);
    assert.ok((lx - 50) * dx + (ly - 60) * dy > 0 && lx > 10 && lx < 90 && ly > 20 && ly < 100, 'label inside its wedge side');
  });
});

test('diverging colour: sign picks the hue, magnitude is monotone and bounded', () => {
  assert.deepEqual(divergingMix(0, 1), { tone: 'zero', pct: 0 });
  assert.deepEqual(divergingMix(NaN, 1), { tone: 'zero', pct: 0 });
  assert.deepEqual(divergingMix(0.5, 0), { tone: 'zero', pct: 0 });
  assert.equal(divergingMix(0.3, 1).tone, 'pos');
  assert.equal(divergingMix(-0.3, 1).tone, 'neg');
  assert.equal(divergingMix(5, 1).pct, 78, 'clamped to maxPct');
  let prev = 0;
  for (let v = 0.01; v <= 1; v += 0.01) { const { pct } = divergingMix(v, 1); assert.ok(pct >= prev && pct <= 78); prev = pct; }
  assert.equal(divergingMix(0.4, 1).pct, divergingMix(-0.4, 1).pct, 'symmetric');
});

test('arrows point the right way and stay within their length', () => {
  for (let d = 0; d < 4; d++) {
    const pts = arrowPoints(d, 100, 100, 40);
    assert.equal(pts.length, 7);
    const [dx, dy] = DIRS[d];
    const tip = pts[0];
    assert.ok(Math.abs(tip[0] - (100 + dx * 20)) < 1e-9 && Math.abs(tip[1] - (100 + dy * 20)) < 1e-9, `tip of arrow ${d}`);
    for (const [x, y] of pts) assert.ok(Math.abs(x - 100) <= 20 + 1e-9 && Math.abs(y - 100) <= 20 + 1e-9);
  }
});

test('bad input is rejected', () => {
  assert.throws(() => layoutGrid({ rows: 0, cols: 3, width: 100, height: 100 }));
});
