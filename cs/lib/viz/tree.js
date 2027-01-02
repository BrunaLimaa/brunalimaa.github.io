/**
 * tree.js — reusable binary-tree visualisation.
 *
 * 1. layoutTree(root, accessors)  PURE, DOM-free, tested in tests/viz/tree-layout.test.js
 *    A tidy layout in the spirit of Reingold & Tilford (1981): subtrees are laid out
 *    bottom-up, each parent is centred over its two children, and sibling subtrees are
 *    pushed apart just enough. One extra constraint is added on top of plain RT: every
 *    node of a left subtree lies strictly left of its parent and every node of a right
 *    subtree strictly right. That keeps the horizontal order equal to the in-order
 *    (= sorted, for a BST) order, which plain RT does not guarantee. Consequences:
 *      - same-depth nodes are at least 1 unit apart (no overlaps)
 *      - consecutive in-order nodes are at least 0.5 units apart
 *      - y = depth, so every parent is exactly one level above its children
 *
 * 2. TreeView  SVG drawer with keyed nodes/edges and animated transitions between
 *    frames (nodes glide to their new positions, new nodes pop, removed nodes fade).
 *    Generic over node shape through accessors, so heaps / red-black trees can reuse
 *    it: pass `nodeClass(node)` to add e.g. "is-red" / "is-black".
 *    Optional extras (all off by default, used by the binary-trie lab): per-node radius,
 *    a second label under the node, labels on edges, edge roles, custom sizes, and a
 *    layout option that puts an only child straight below its parent.
 *
 * Nothing touches the DOM at import time, so Node's test runner can import this file.
 */

const HALF = 0.5;

export const defaultAccessors = Object.freeze({
  key: (n) => n.key,
  left: (n) => n.left,
  right: (n) => n.right,
  label: (n) => String(n.key),
});

/**
 * @param options.singleChildOffset  horizontal offset of an only child from its parent,
 *   in units (default 0.5, the BST look). 0 puts an only child straight below its parent,
 *   which keeps long one-child chains (e.g. binary tries) from drifting sideways; the
 *   in-order guarantee below then becomes non-strict for those chains.
 * @returns {{ nodes: Map<any,{x:number,y:number,depth:number,node:any,parent:any|null}>,
 *             edges: Array<{from:any,to:any}>, minX:number, maxX:number, width:number, depth:number }}
 *   x in layout units (min x normalised to 0), y = depth (root 0). Empty tree: no nodes, depth -1.
 */
export function layoutTree(root, accessors = {}, { singleChildOffset = HALF } = {}) {
  const acc = { ...defaultAccessors, ...accessors };
  const nodes = new Map();
  const edges = [];
  if (!root) return { nodes, edges, minX: 0, maxX: 0, width: 0, depth: -1 };

  // Pass 1 (post-order): child offsets relative to the parent + subtree extents.
  const info = new Map(); // node -> { dl, dr, lo, hi }
  const measure = (n) => {
    const L = acc.left(n), R = acc.right(n);
    const li = L ? measure(L) : null;
    const ri = R ? measure(R) : null;
    const off = li && ri ? HALF : singleChildOffset;
    let dl = li ? off + li.hi : 0;    // left child sits at -dl
    let dr = ri ? off - ri.lo : 0;    // right child sits at +dr
    if (li && ri) dl = dr = Math.max(dl, dr); // centre the parent
    const m = { dl, dr, lo: li ? -dl + li.lo : 0, hi: ri ? dr + ri.hi : 0 };
    info.set(n, m);
    return m;
  };
  const rootInfo = measure(root);

  // Pass 2 (pre-order): absolute positions.
  let maxDepth = 0;
  const place = (n, x, depth, parentKey) => {
    const k = acc.key(n);
    if (nodes.has(k)) throw new Error(`layoutTree: duplicate node key ${k}`);
    nodes.set(k, { x, y: depth, depth, node: n, parent: parentKey });
    if (parentKey !== null) edges.push({ from: parentKey, to: k });
    maxDepth = Math.max(maxDepth, depth);
    const m = info.get(n);
    const L = acc.left(n), R = acc.right(n);
    if (L) place(L, x - m.dl, depth + 1, k);
    if (R) place(R, x + m.dr, depth + 1, k);
  };
  place(root, 0 - rootInfo.lo, 0, null);

  const width = rootInfo.hi - rootInfo.lo;
  return { nodes, edges, minX: 0, maxX: width, width, depth: maxDepth };
}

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

export class TreeView {
  /**
   * @param {HTMLElement} container  scrollable host (gets class "tree-view")
   * @param {object} opts
   *   accessors    {key,left,right,label}
   *   nodeClass    (node) => string   extra classes per node (e.g. red/black)
   *   onSelect     (key) => void      click / tap on a node
   *   ariaLabel    (layout) => string description for the SVG
   *   Optional (default: off, the BST look is unchanged):
   *   sizes        { normal: {r,unit,level,pad}, compact: {...} } overrides (partial is fine)
   *   layout       options for layoutTree, e.g. { singleChildOffset: 0 }
   *   nodeRadius   (node, r) => number    radius per node (e.g. small dots for empty nodes)
   *   sublabel     (node) => string        second label drawn under the node
   *   nodeTitle    (node) => string        tooltip (<title>) per node
   *   edgeLabel    (child, parent, { role, progress }) => string | [{ text, cls }] | null
   *                label beside the edge into `child` (left children: left side, right: right side)
   *   minScale     0..1: when the drawing is wider than the container, shrink it down to this
   *                factor before falling back to panning (default 1: never shrink)
   *   edgeLabelAt  0..1, where along the edge (parent → child) the label sits (default 0.5)
   * Frames may also carry highlight.edgeRoles { [childKey]: role } (class "role-<role>" on the
   * edge and its label) and highlight.edgeProgress { [childKey]: any } (passed to edgeLabel).
   */
  constructor(container, opts = {}) {
    this.container = container;
    this.acc = { ...defaultAccessors, ...(opts.accessors || {}) };
    this.nodeClass = opts.nodeClass || (() => '');
    this.onSelect = opts.onSelect || null;
    this.ariaLabel = opts.ariaLabel || ((lay) => `Tree with ${lay.nodes.size} node${lay.nodes.size === 1 ? '' : 's'}`);
    this.pos = new Map();      // key -> {x,y} current pixel position
    this.nodeEls = new Map();  // key -> <g>
    this.edgeEls = new Map();  // child key -> <line>
    this.frame = null;
    this.raf = 0;
    this.sizes = opts.sizes || null;
    this.layoutOptions = opts.layout || undefined;
    this.nodeRadius = opts.nodeRadius || null;
    this.sublabel = opts.sublabel || null;
    this.nodeTitle = opts.nodeTitle || null;
    this.edgeLabel = opts.edgeLabel || null;
    this.edgeLabelEls = new Map(); // child key -> <text>
    this.edgeLabelAt = opts.edgeLabelAt ?? 0.5;
    this.minScale = opts.minScale ?? 1;
    this.scale = 1;

    container.classList.add('tree-view');
    this.svg = el('svg', { role: 'img', class: 'tree-view__svg' });
    this.titleEl = el('title');
    this.svg.append(this.titleEl);
    this.gEdges = el('g', { class: 'tree-view__edges' });
    this.gNodes = el('g', { class: 'tree-view__nodes' });
    this.svg.append(this.gEdges, this.gNodes);
    if (this.edgeLabel) {
      this.gEdgeLabels = el('g', { class: 'tree-view__edge-labels' });
      this.gNodes.before(this.gEdgeLabels);
    }
    this.emptyEl = document.createElement('p');
    this.emptyEl.className = 'tree-view__empty';
    this.emptyEl.textContent = 'Empty tree. Insert a key to plant the root.';
    container.append(this.svg, this.emptyEl);

    this.svg.addEventListener('click', (e) => {
      if (this.dragged) return;
      const g = e.target.closest?.('.tree-node');
      if (g && this.onSelect && !g.classList.contains('is-exiting')) this.onSelect(this.keyOf(g));
    });
    this.installPan();
    if ('ResizeObserver' in window) {
      let w = container.clientWidth;
      this.ro = new ResizeObserver(() => {
        if (Math.abs(container.clientWidth - w) > 1) { w = container.clientWidth; if (this.frame) this.render(this.frame, { duration: 0 }); }
      });
      this.ro.observe(container);
    }
  }

  keyOf(g) {
    const raw = g.dataset.key;
    return g.dataset.keyType === 'number' ? Number(raw) : raw;
  }

  metrics() {
    const compact = this.container.clientWidth < 520;
    const base = compact ? { r: 17, unit: 42, level: 62, pad: 28 } : { r: 21, unit: 58, level: 76, pad: 36 };
    if (!this.sizes) return base;
    return { ...base, ...((compact ? this.sizes.compact : this.sizes.normal) || {}) };
  }

  /** frame: { tree, highlight?: {nodes, edges, path}, floating?: [{key, anchor}] } */
  render(frame, { duration = 420 } = {}) {
    this.frame = frame;
    const { r, unit, level, pad } = this.metrics();
    const lay = layoutTree(frame.tree, this.acc, this.layoutOptions);
    const hl = frame.highlight || {};
    const roles = hl.nodes || {};
    const hlEdges = new Set((hl.edges || []).map(([a, b]) => `${a}>${b}`));
    const onPath = new Set(hl.path || []);
    const floating = frame.floating || [];

    // Canvas size: content centred, scroll (pan) when it exceeds the container.
    const contentW = lay.width * unit + pad * 2 + (floating.length ? unit : 0);
    const contentH = Math.max(0, lay.depth) * level + pad * 2 + (floating.length ? level * 0.4 : 0);
    const cw = this.container.clientWidth || contentW;
    const ch = this.container.clientHeight || contentH;
    const s = this.minScale < 1 && contentW > cw ? Math.max(this.minScale, cw / contentW) : 1;
    this.scale = s;
    const W = Math.max(cw / s, contentW);
    const H = Math.max((ch - 4) / s, contentH, 120);
    const ox = (W - contentW) / 2 + pad;
    const oy = Math.max(pad + (floating.length ? level * 0.4 : 0), (H - contentH) / 2 + pad * 0.6);
    this.svg.setAttribute('width', W * s);
    this.svg.setAttribute('height', H * s);
    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.container.classList.toggle('is-pannable', W * s > cw + 1 || H * s > ch + 1);
    this.titleEl.textContent = this.ariaLabel(lay, frame);
    this.emptyEl.hidden = lay.nodes.size > 0 || floating.length > 0;

    // Target pixel positions.
    const target = new Map();
    for (const [k, p] of lay.nodes) target.set(k, { x: ox + p.x * unit, y: oy + p.y * level });
    for (const f of floating) {
      const a = target.get(f.anchor) || { x: ox, y: oy };
      target.set(f.key, { x: a.x + unit * 0.95, y: a.y - level * 0.55 });
    }
    const floatSet = new Set(floating.map((f) => f.key));

    // Nodes: enter / update / exit.
    const seen = new Set();
    for (const [k, t] of target) {
      seen.add(k);
      let g = this.nodeEls.get(k);
      const info = lay.nodes.get(k);
      const n = info ? info.node : null;
      if (!g || g.classList.contains('is-exiting')) {
        if (g) g.remove();
        g = el('g', { class: 'tree-node' });
        g.dataset.key = String(k);
        g.dataset.keyType = typeof k;
        const inner = el('g', { class: 'tree-node__body' });
        inner.append(el('circle', { r, class: 'tree-node__circle' }), el('text', { class: 'tree-node__label', 'text-anchor': 'middle', dy: '0.35em' }));
        if (this.nodeTitle) g.append(el('title'));
        g.append(inner);
        // outside the body, so the "current" zoom and pop animations do not stretch it
        if (this.sublabel) g.append(el('text', { class: 'tree-node__sublabel', 'text-anchor': 'middle' }));
        this.gNodes.append(g);
        this.nodeEls.set(k, g);
        if (!this.pos.has(k)) this.pos.set(k, { ...t });
        if (duration > 0) g.classList.add('is-entering');
      }
      const rr = this.nodeRadius && n ? this.nodeRadius(n, r) : r;
      g.querySelector('circle').setAttribute('r', rr);
      g.querySelector('text').textContent = n ? this.acc.label(n) : String(k);
      if (this.sublabel) {
        const sub = g.querySelector('.tree-node__sublabel');
        sub.textContent = n ? this.sublabel(n) || '' : '';
        sub.setAttribute('y', (rr + 13).toFixed(1));
      }
      if (this.nodeTitle) g.querySelector('title').textContent = n ? this.nodeTitle(n) || '' : '';
      const role = roles[k] || '';
      g.setAttribute('class', ['tree-node', role && `role-${role}`, onPath.has(k) && 'on-path', floatSet.has(k) && 'is-floating', n ? this.nodeClass(n) : '', g.classList.contains('is-entering') && 'is-entering'].filter(Boolean).join(' '));
      if (g.classList.contains('is-entering')) setTimeout(() => g.classList.remove('is-entering'), 600);
    }
    for (const [k, g] of this.nodeEls) {
      if (seen.has(k)) continue;
      if (duration > 0) {
        g.classList.add('is-exiting');
        setTimeout(() => { if (this.nodeEls.get(k) === g && g.classList.contains('is-exiting')) { g.remove(); this.nodeEls.delete(k); this.pos.delete(k); } }, 320);
      } else { g.remove(); this.nodeEls.delete(k); this.pos.delete(k); }
    }

    // Edges keyed by child.
    const edgeRoles = hl.edgeRoles || {};
    const edgeSeen = new Set();
    for (const e of lay.edges) {
      edgeSeen.add(e.to);
      let line = this.edgeEls.get(e.to);
      if (!line) {
        line = el('line', { class: 'tree-edge' });
        this.gEdges.append(line);
        this.edgeEls.set(e.to, line);
      }
      line.dataset.from = String(e.from);
      line.dataset.fromType = typeof e.from;
      line.setAttribute('class', `tree-edge${hlEdges.has(`${e.from}>${e.to}`) ? ' is-highlighted' : ''}${edgeRoles[e.to] ? ` role-${edgeRoles[e.to]}` : ''}`);
    }
    for (const [k, line] of this.edgeEls) if (!edgeSeen.has(k)) { line.remove(); this.edgeEls.delete(k); }
    if (this.edgeLabel) this.renderEdgeLabels(lay, hlEdges, edgeRoles, hl.edgeProgress || {});

    this.animateTo(target, duration);
    this.revealFocus(roles, target, duration);
  }

  renderEdgeLabels(lay, hlEdges, edgeRoles, edgeProgress) {
    const seen = new Set();
    for (const e of lay.edges) {
      const child = lay.nodes.get(e.to).node, parent = lay.nodes.get(e.from).node;
      const value = this.edgeLabel(child, parent, { role: edgeRoles[e.to] || null, progress: edgeProgress[e.to] ?? null });
      if (value == null || value === '') continue;
      seen.add(e.to);
      let t = this.edgeLabelEls.get(e.to);
      if (!t) {
        t = el('text', { class: 'tree-edge__label', dy: '0.35em' });
        this.gEdgeLabels.append(t);
        this.edgeLabelEls.set(e.to, t);
      }
      t.dataset.from = String(e.from);
      t.dataset.fromType = typeof e.from;
      const side = this.acc.left(parent) === child ? 'left' : 'right';
      t.dataset.side = side;
      t.setAttribute('text-anchor', side === 'left' ? 'end' : 'start');
      t.setAttribute('class', `tree-edge__label${hlEdges.has(`${e.from}>${e.to}`) ? ' is-highlighted' : ''}${edgeRoles[e.to] ? ` role-${edgeRoles[e.to]}` : ''}`);
      t.replaceChildren();
      for (const seg of typeof value === 'string' ? [{ text: value }] : value) {
        const span = el('tspan', seg.cls ? { class: seg.cls } : {});
        span.textContent = seg.text;
        t.append(span);
      }
    }
    for (const [k, t] of this.edgeLabelEls) if (!seen.has(k)) { t.remove(); this.edgeLabelEls.delete(k); }
  }

  animateTo(target, duration) {
    cancelAnimationFrame(this.raf);
    const from = new Map();
    for (const [k, t] of target) from.set(k, this.pos.get(k) || { ...t });
    const apply = (p) => {
      for (const [k, t] of target) {
        const f = from.get(k);
        const cur = { x: f.x + (t.x - f.x) * p, y: f.y + (t.y - f.y) * p };
        this.pos.set(k, cur);
        this.nodeEls.get(k)?.setAttribute('transform', `translate(${cur.x.toFixed(2)} ${cur.y.toFixed(2)})`);
      }
      for (const [childKey, line] of this.edgeEls) {
        const fk = line.dataset.fromType === 'number' ? Number(line.dataset.from) : line.dataset.from;
        const a = this.pos.get(fk), b = this.pos.get(childKey);
        if (!a || !b) continue;
        line.setAttribute('x1', a.x.toFixed(2)); line.setAttribute('y1', a.y.toFixed(2));
        line.setAttribute('x2', b.x.toFixed(2)); line.setAttribute('y2', b.y.toFixed(2));
      }
      for (const [childKey, t] of this.edgeLabelEls) {
        const fk = t.dataset.fromType === 'number' ? Number(t.dataset.from) : t.dataset.from;
        const a = this.pos.get(fk), b = this.pos.get(childKey);
        if (!a || !b) continue;
        const gap = 7;
        const f = this.edgeLabelAt;
        t.setAttribute('x', (a.x + (b.x - a.x) * f + (t.dataset.side === 'left' ? -gap : gap)).toFixed(2));
        t.setAttribute('y', (a.y + (b.y - a.y) * f).toFixed(2));
      }
    };
    if (duration <= 0) { apply(1); return; }
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      apply(easeInOut(p));
      if (p < 1) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** Keep the "current" (or first highlighted) node visible when the tree is panned. */
  revealFocus(roles, target, duration) {
    const keys = Object.keys(roles);
    if (!keys.length) return;
    const pick = keys.find((k) => roles[k] === 'current') ?? keys[keys.length - 1];
    const t0 = target.get(Number.isNaN(Number(pick)) ? pick : Number(pick)) || target.get(pick);
    if (!t0) return;
    const t = { x: t0.x * this.scale, y: t0.y * this.scale };
    const c = this.container;
    const m = 60;
    let left = c.scrollLeft, top = c.scrollTop;
    if (t.x < c.scrollLeft + m || t.x > c.scrollLeft + c.clientWidth - m) left = t.x - c.clientWidth / 2;
    if (t.y < c.scrollTop + m || t.y > c.scrollTop + c.clientHeight - m) top = t.y - c.clientHeight / 2;
    if (left !== c.scrollLeft || top !== c.scrollTop) c.scrollTo({ left, top, behavior: duration > 0 ? 'smooth' : 'auto' });
  }

  /** Mouse drag-to-pan (touch uses native scrolling). */
  installPan() {
    const c = this.container;
    let start = null;
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || !c.classList.contains('is-pannable')) return;
      start = { x: e.clientX, y: e.clientY, l: c.scrollLeft, t: c.scrollTop, id: e.pointerId };
      this.dragged = false;
    });
    c.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!this.dragged && Math.hypot(dx, dy) < 5) return;
      if (!this.dragged) { this.dragged = true; c.setPointerCapture?.(e.pointerId); c.classList.add('is-panning'); }
      c.scrollLeft = start.l - dx; c.scrollTop = start.t - dy;
    });
    const end = () => {
      if (!start) return;
      start = null;
      c.classList.remove('is-panning');
      setTimeout(() => { this.dragged = false; }, 0);
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }

  destroy() { cancelAnimationFrame(this.raf); this.ro?.disconnect(); this.container.replaceChildren(); }
}
