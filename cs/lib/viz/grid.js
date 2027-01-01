/**
 * grid.js — reusable gridworld visualisation (Q-learning today; grid search later).
 *
 * 1. Pure, DOM-free helpers (tested in tests/viz/grid.test.js):
 *      layoutGrid({ rows, cols, width, height, ... })  square cells, centred, with label gutters
 *      triangles(cell)                                  the 4 action wedges of a cell [up, right, down, left]
 *      cellAt(layout, x, y)                             pixel -> cell index (or -1)
 *      divergingMix(v, scale)                           value -> { tone, pct } for a two-hue diverging fill
 *      arrowPoints(dir, cx, cy, len)                    a small arrow polygon pointing up/right/down/left
 *
 * 2. GridView: an SVG drawer. It owns no state; call render(scene, { duration }) with
 *      scene = {
 *        rows, cols, cells,               cell type chars: "." "#" "G" "P" "S"
 *        values4(s) -> [4] | null,        per-action values (drawn as 4 coloured wedges)
 *        value(s) -> number | null,       per-cell value (heat view, used when mode === 'v')
 *        mode: 'q' | 'v',
 *        scale,                           |value| that maps to full colour (> 0)
 *        arrows(s) -> dirs[],             solid arrows (e.g. greedy policy)
 *        ghostArrows(s) -> dirs[],        outlined arrows (e.g. optimal policy overlay)
 *        badge(s) -> string | null,       text for special cells ("+1", "−100")
 *        agent: s | null, agentMood: 'happy' | 'fallen' | 'bump' | null,
 *        marks: { from, to, wedge: { s, a } },
 *        cursor: s | null,
 *        numbers: boolean,                print values inside wedges/cells when they fit
 *        fmt(v) -> string,
 *        title: string                    accessible description of the picture
 *      }
 *    Colours come from CSS custom properties (--q-pos, --q-neg, --q-zero), so light and
 *    dark themes are handled in glossary.css, not here.
 *
 * Nothing touches the DOM at import time, so Node's test runner can import this file.
 */

export const DIRS = Object.freeze([[0, -1], [1, 0], [0, 1], [-1, 0]]); // up, right, down, left as [dx, dy]

/**
 * @returns {{ size, ox, oy, gridW, gridH, width, height, gutter, cells: Array<{s,r,c,x,y,size}> }}
 *   width/height are the canvas size passed in; cells are squares of side `size`,
 *   the whole grid (plus label gutter) centred in the canvas.
 */
export function layoutGrid({ rows, cols, width, height, pad = 12, gutter = 18, maxCell = 112, minCell = 18 }) {
  if (!(rows > 0 && cols > 0)) throw new Error('layoutGrid: rows and cols must be positive');
  const availW = Math.max(0, width - pad * 2 - gutter);
  const availH = Math.max(0, height - pad * 2 - gutter);
  const size = Math.max(minCell, Math.min(maxCell, Math.floor(Math.min(availW / cols, availH / rows))));
  const gridW = size * cols, gridH = size * rows;
  const ox = Math.max(pad + gutter, Math.round((width - gridW - gutter) / 2) + gutter);
  const oy = Math.max(pad + gutter, Math.round((height - gridH - gutter) / 2) + gutter);
  const cells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push({ s: r * cols + c, r, c, x: ox + c * size, y: oy + r * size, size });
  return { size, ox, oy, gridW, gridH, width: Math.max(width, ox + gridW + pad), height: Math.max(height, oy + gridH + pad), gutter, rows, cols, cells };
}

/** Four wedges meeting at the centre, in action order up, right, down, left. Points are [x, y]. */
export function triangles({ x, y, size }) {
  const cx = x + size / 2, cy = y + size / 2;
  const tl = [x, y], tr = [x + size, y], br = [x + size, y + size], bl = [x, y + size], c = [cx, cy];
  return [[tl, tr, c], [tr, br, c], [br, bl, c], [bl, tl, c]];
}

/** Where to print a wedge's value: 60% of the way from the centre towards the edge. */
export function wedgeLabelPos({ x, y, size }, dir) {
  const cx = x + size / 2, cy = y + size / 2;
  const [dx, dy] = DIRS[dir];
  const k = dx ? 0.3 : 0.31; // side labels are wider than they are tall
  return [cx + dx * size * k, cy + dy * size * k];
}

export function cellAt(lay, px, py) {
  const c = Math.floor((px - lay.ox) / lay.size), r = Math.floor((py - lay.oy) / lay.size);
  if (r < 0 || c < 0 || r >= lay.rows || c >= lay.cols) return -1;
  return r * lay.cols + c;
}

/**
 * Diverging colour: sign picks the hue, magnitude the strength. A square-root curve keeps
 * small values visible next to large ones. pct is a color-mix percentage in [0, maxPct].
 */
export function divergingMix(v, scale, maxPct = 78) {
  if (!Number.isFinite(v) || !(scale > 0) || v === 0) return { tone: 'zero', pct: 0 };
  const t = Math.sqrt(Math.min(1, Math.abs(v) / scale));
  const pct = Math.round(t * maxPct);
  return pct === 0 ? { tone: 'zero', pct: 0 } : { tone: v > 0 ? 'pos' : 'neg', pct };
}

/** Arrow polygon (7 points) centred on (cx, cy), total length `len`, pointing in `dir`. */
export function arrowPoints(dir, cx, cy, len) {
  const h = len / 2, head = len * 0.45, w = len * 0.42, stem = len * 0.14;
  // pointing up, then rotate
  const pts = [[0, -h], [w, -h + head], [stem, -h + head], [stem, h], [-stem, h], [-stem, -h + head], [-w, -h + head]];
  const rot = { 0: ([px, py]) => [px, py], 1: ([px, py]) => [-py, px], 2: ([px, py]) => [-px, -py], 3: ([px, py]) => [py, -px] }[dir];
  return pts.map((p) => { const [rx, ry] = rot(p); return [cx + rx, cy + ry]; });
}

const ptsAttr = (pts) => pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ');

/* ================================================================== */
/* SVG drawer                                                          */
/* ================================================================== */
const SVG_NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}) => {
  const e = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const fillFor = ({ tone, pct }) => (tone === 'zero' ? 'var(--q-zero)' : `color-mix(in srgb, var(--q-${tone}) ${pct}%, var(--q-zero))`);

export class GridView {
  /**
   * @param {HTMLElement} container
   * @param {object} opts  onCell(s, event)  click / tap on a cell
   */
  constructor(container, opts = {}) {
    this.container = container;
    this.onCell = opts.onCell || null;
    this.scene = null;
    this.structKey = '';
    this.agentPos = null;
    this.raf = 0;
    container.classList.add('grid-view');
    this.svg = el('svg', { class: 'grid-view__svg', role: 'img' });
    this.titleEl = el('title');
    this.svg.append(this.titleEl);
    container.append(this.svg);
    this.svg.addEventListener('click', (e) => {
      if (!this.onCell || !this.lay) return;
      const pt = this.svg.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      const m = this.svg.getScreenCTM();
      if (!m) return;
      const p = pt.matrixTransform(m.inverse());
      const s = cellAt(this.lay, p.x, p.y);
      if (s >= 0) this.onCell(s, e);
    });
    if ('ResizeObserver' in window) {
      let w = 0, h = 0;
      this.ro = new ResizeObserver(() => {
        const cw = container.clientWidth, ch = container.clientHeight;
        if (Math.abs(cw - w) > 1 || Math.abs(ch - h) > 1) { w = cw; h = ch; if (this.scene) this.render(this.scene, { duration: 0 }); }
      });
      this.ro.observe(container);
    }
  }

  /** (Re)build the static structure when the grid shape, types or canvas size change. */
  build(scene) {
    const W = this.container.clientWidth || 480, H = this.container.clientHeight || 320;
    const lay = layoutGrid({ rows: scene.rows, cols: scene.cols, width: W, height: H, gutter: W < 420 ? 14 : 18 });
    const key = `${scene.rows}x${scene.cols}|${scene.cells.join('')}|${lay.size}|${lay.width}x${lay.height}`;
    if (key === this.structKey) return;
    this.structKey = key;
    this.lay = lay;
    this.svg.setAttribute('width', lay.width);
    this.svg.setAttribute('height', lay.height);
    this.svg.setAttribute('viewBox', `0 0 ${lay.width} ${lay.height}`);
    for (const n of [...this.svg.childNodes]) if (n !== this.titleEl) n.remove();

    const gLabels = el('g', { class: 'grid-view__labels', 'aria-hidden': 'true' });
    const fs = Math.max(10, Math.min(13, lay.size * 0.28));
    for (let c = 0; c < scene.cols; c++) gLabels.append(Object.assign(el('text', { x: lay.ox + (c + 0.5) * lay.size, y: lay.oy - 5, 'text-anchor': 'middle', 'font-size': fs }), { textContent: String(c) }));
    for (let r = 0; r < scene.rows; r++) gLabels.append(Object.assign(el('text', { x: lay.ox - 6, y: lay.oy + (r + 0.5) * lay.size, 'text-anchor': 'end', dy: '0.35em', 'font-size': fs }), { textContent: String(r) }));

    this.gCells = el('g', { class: 'grid-view__cells' });
    this.cellEls = [];
    const numFs = Math.max(9, Math.min(11.5, lay.size * 0.108));
    for (const cell of lay.cells) {
      const type = scene.cells[cell.s];
      const g = el('g', { class: `gcell gcell--${{ '.': 'empty', '#': 'wall', G: 'goal', P: 'pit', S: 'start' }[type]}` });
      const rect = el('rect', { x: cell.x, y: cell.y, width: cell.size, height: cell.size, class: 'gcell__bg' });
      g.append(rect);
      const rec = { g, rect, wedges: null, nums: null, vText: null, badge: null };
      if (type === '.' || type === 'S') {
        rec.wedges = triangles(cell).map((pts) => { const p = el('polygon', { points: ptsAttr(pts), class: 'gcell__wedge' }); g.append(p); return p; });
        rec.nums = [0, 1, 2, 3].map((d) => {
          const [tx, ty] = wedgeLabelPos(cell, d);
          const t = el('text', { x: tx.toFixed(1), y: ty.toFixed(1), 'text-anchor': 'middle', dy: '0.35em', 'font-size': numFs, class: 'gcell__num' });
          g.append(t); return t;
        });
        rec.vText = el('text', { x: cell.x + cell.size / 2, y: cell.y + cell.size / 2, 'text-anchor': 'middle', dy: '0.35em', 'font-size': Math.max(10, Math.min(17, lay.size * 0.2)), class: 'gcell__vnum' });
        g.append(rec.vText);
        if (type === 'S') {
          const st = el('text', { x: cell.x + 4, y: cell.y + 4, dy: '0.8em', 'font-size': Math.max(9, Math.min(12, lay.size * 0.16)), class: 'gcell__tag' });
          st.textContent = 'start';
          if (lay.size >= 44) g.append(st);
        }
      } else if (type === '#') {
        g.append(el('path', { class: 'gcell__hatch', d: hatch(cell) }));
      } else {
        // goal: a little flag; pit: a hole with spikes
        const cx = cell.x + cell.size / 2, cy = cell.y + cell.size / 2, u = cell.size;
        if (type === 'G') {
          g.append(el('path', { class: 'gcell__icon', d: `M${cx - u * 0.14} ${cy + u * 0.16} V${cy - u * 0.3} l${u * 0.3} ${u * 0.1} l${-u * 0.3} ${u * 0.1}` }));
        } else {
          g.append(el('ellipse', { class: 'gcell__hole', cx, cy: cy - u * 0.04, rx: u * 0.3, ry: u * 0.16 }));
        }
        rec.badge = el('text', { x: cx, y: cell.y + cell.size - Math.max(5, u * 0.1), 'text-anchor': 'middle', 'font-size': Math.max(9, Math.min(15, u * 0.2)), class: 'gcell__badge' });
        g.append(rec.badge);
      }
      this.gCells.append(g);
      this.cellEls.push(rec);
    }
    this.gGrid = el('path', { class: 'grid-view__lines', d: gridLines(lay) });
    this.gArrows = el('g', { class: 'grid-view__arrows', 'aria-hidden': 'true' });
    this.gMarks = el('g', { class: 'grid-view__marks', 'aria-hidden': 'true' });
    this.markFrom = el('rect', { class: 'gmark gmark--from', rx: 4 });
    this.markTo = el('rect', { class: 'gmark gmark--to', rx: 4 });
    this.markWedge = el('polygon', { class: 'gmark gmark--wedge' });
    this.cursorEl = el('rect', { class: 'gmark gmark--cursor', rx: 5 });
    this.gMarks.append(this.markFrom, this.markTo, this.markWedge, this.cursorEl);
    this.agentEl = buildAgent(lay.size >= 76 ? lay.size * 0.8 : lay.size);
    this.svg.append(gLabels, this.gCells, this.gGrid, this.gArrows, this.gMarks, this.agentEl);
    this.agentPos = null;
  }

  render(scene, { duration = 0 } = {}) {
    this.scene = scene;
    this.build(scene);
    const lay = this.lay;
    const fmt = scene.fmt || ((v) => v.toFixed(2));
    const showNums = scene.numbers !== false && lay.size >= 76;
    const showV = scene.numbers !== false && lay.size >= 40;
    this.titleEl.textContent = scene.title || `Grid, ${scene.rows} rows by ${scene.cols} columns`;
    this.svg.classList.toggle('is-vmode', scene.mode === 'v');

    for (const cell of lay.cells) {
      const rec = this.cellEls[cell.s];
      if (rec.badge) rec.badge.textContent = lay.size >= 44 ? scene.badge?.(cell.s) ?? '' : '';
      if (!rec.wedges) continue;
      const q = scene.values4?.(cell.s) || null;
      if (scene.mode === 'v') {
        const v = scene.value?.(cell.s);
        const f = fillFor(divergingMix(v ?? 0, scene.scale));
        rec.wedges.forEach((w) => { w.style.fill = f; });
        rec.nums.forEach((t) => { t.textContent = ''; });
        rec.vText.textContent = showV && v != null ? fmt(v) : '';
      } else {
        rec.wedges.forEach((w, d) => { w.style.fill = fillFor(divergingMix(q ? q[d] : 0, scene.scale)); });
        rec.nums.forEach((t, d) => { t.textContent = showNums && q ? fmt(q[d]) : ''; });
        rec.vText.textContent = '';
      }
    }

    // arrows: ghost (optimal) below, solid (greedy) on top
    this.gArrows.replaceChildren();
    const len = lay.size * (showNums && scene.mode !== 'v' ? 0.2 : 0.42);
    for (const cell of lay.cells) {
      const cx = cell.x + cell.size / 2, cy = cell.y + cell.size / 2;
      // the optimal outline is drawn around the centre, larger than the solid arrow: when the two agree the
      // solid arrow sits inside its outline; when they disagree the outline points elsewhere
      for (const d of scene.ghostArrows?.(cell.s) || []) {
        this.gArrows.append(el('polygon', { class: 'garrow garrow--ghost', points: ptsAttr(arrowPoints(d, cx, cy, len * 1.38)) }));
      }
      const solid = scene.arrows?.(cell.s) || [];
      if (solid.length === 4) this.gArrows.append(el('circle', { class: 'garrow garrow--none', cx, cy, r: Math.max(2.5, lay.size * 0.05) }));
      else for (const d of solid) this.gArrows.append(el('polygon', { class: 'garrow', points: ptsAttr(arrowPoints(d, cx, cy, len)) }));
    }

    // marks
    const place = (rect, s, inset) => {
      if (s == null || s < 0) { rect.setAttribute('visibility', 'hidden'); return; }
      const c = lay.cells[s];
      rect.setAttribute('visibility', 'visible');
      rect.setAttribute('x', c.x + inset); rect.setAttribute('y', c.y + inset);
      rect.setAttribute('width', c.size - inset * 2); rect.setAttribute('height', c.size - inset * 2);
    };
    const m = scene.marks || {};
    place(this.markFrom, m.from, 2);
    place(this.markTo, m.to != null && m.to !== m.from ? m.to : null, 4);
    place(this.cursorEl, scene.cursor, 1.5);
    if (m.wedge && m.wedge.s >= 0) {
      this.markWedge.setAttribute('points', ptsAttr(triangles(lay.cells[m.wedge.s])[m.wedge.a]));
      this.markWedge.setAttribute('visibility', 'visible');
      this.markWedge.classList.remove('is-pulse');
      if (duration > 0) { void this.markWedge.getBoundingClientRect(); this.markWedge.classList.add('is-pulse'); }
    } else this.markWedge.setAttribute('visibility', 'hidden');

    // agent
    if (scene.agent == null || scene.agent < 0) { this.agentEl.setAttribute('visibility', 'hidden'); this.agentPos = null; return; }
    this.agentEl.setAttribute('visibility', 'visible');
    const c = lay.cells[scene.agent];
    const target = { x: c.x + c.size / 2, y: c.y + c.size / 2 };
    const body = this.agentEl.firstChild;
    body.setAttribute('class', `agent__body${scene.agentMood ? ` is-${scene.agentMood}` : ''}`);
    if (duration > 0 && scene.agentMood) { body.classList.remove('is-anim'); void body.getBoundingClientRect(); body.classList.add('is-anim'); }
    this.moveAgent(target, duration);
  }

  moveAgent(target, duration) {
    cancelAnimationFrame(this.raf);
    const from = this.agentPos || target;
    const apply = (p) => {
      const x = from.x + (target.x - from.x) * p, y = from.y + (target.y - from.y) * p;
      this.agentPos = { x, y };
      this.agentEl.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    };
    if (duration <= 0 || (from.x === target.x && from.y === target.y)) { apply(1); return; }
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      apply(easeInOut(p));
      if (p < 1) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** Pixel rectangle of cell s relative to the container (for scrolling a cursor into view). */
  cellRect(s) { return this.lay?.cells[s] || null; }

  destroy() { cancelAnimationFrame(this.raf); this.ro?.disconnect(); this.container.replaceChildren(); }
}

function gridLines(lay) {
  let d = '';
  for (let r = 0; r <= lay.rows; r++) d += `M${lay.ox} ${lay.oy + r * lay.size}h${lay.gridW}`;
  for (let c = 0; c <= lay.cols; c++) d += `M${lay.ox + c * lay.size} ${lay.oy}v${lay.gridH}`;
  return d;
}

function hatch({ x, y, size }) {
  const step = Math.max(6, size / 6);
  let d = '';
  for (let k = step; k < size * 2; k += step) {
    const x0 = x + Math.max(0, k - size), y0 = y + Math.min(size, k);
    const x1 = x + Math.min(size, k), y1 = y + Math.max(0, k - size);
    d += `M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return d;
}

/** The little robot. Drawn around (0, 0); the outer <g> is translated. */
function buildAgent(size) {
  const u = size * 0.3;
  const g = el('g', { class: 'agent', 'aria-hidden': 'true' });
  const body = el('g', { class: 'agent__body' });
  body.append(
    el('line', { class: 'agent__line', x1: 0, y1: -u * 0.78, x2: 0, y2: -u * 1.12 }),
    el('circle', { class: 'agent__bulb', cx: 0, cy: -u * 1.18, r: Math.max(2, u * 0.16) }),
    el('rect', { class: 'agent__shell', x: -u * 0.8, y: -u * 0.78, width: u * 1.6, height: u * 1.42, rx: u * 0.42 }),
    el('rect', { class: 'agent__face', x: -u * 0.56, y: -u * 0.5, width: u * 1.12, height: u * 0.66, rx: u * 0.22 }),
    el('circle', { class: 'agent__eye', cx: -u * 0.24, cy: -u * 0.17, r: Math.max(1.4, u * 0.11) }),
    el('circle', { class: 'agent__eye', cx: u * 0.24, cy: -u * 0.17, r: Math.max(1.4, u * 0.11) }),
    el('rect', { class: 'agent__foot', x: -u * 0.62, y: u * 0.6, width: u * 0.42, height: u * 0.2, rx: u * 0.1 }),
    el('rect', { class: 'agent__foot', x: u * 0.2, y: u * 0.6, width: u * 0.42, height: u * 0.2, rx: u * 0.1 }),
  );
  g.append(body);
  return g;
}
