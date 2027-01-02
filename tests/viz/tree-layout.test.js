import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutTree } from '../../cs/lib/viz/tree.js';
import * as bst from '../../cs/algos/bst.js';
import { mulberry32, randInt } from '../helpers/prng.js';

function inorderNodes(t, out = []) {
  if (t) { inorderNodes(t.left, out); out.push(t); inorderNodes(t.right, out); }
  return out;
}

function checkLayout(t) {
  const lay = layoutTree(t);
  assert.equal(lay.nodes.size, bst.size(t));
  if (!t) { assert.equal(lay.depth, -1); return lay; }
  const all = [...lay.nodes.values()];
  // no overlaps: nodes on the same level are at least 1 unit apart
  const byDepth = new Map();
  for (const p of all) (byDepth.get(p.depth) || byDepth.set(p.depth, []).get(p.depth)).push(p.x);
  for (const xs of byDepth.values()) {
    xs.sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 1 - 1e-9, 'same-depth nodes >= 1 unit apart');
  }
  // parent exactly one level above each child, edges match the tree
  assert.equal(lay.edges.length, bst.size(t) - 1);
  for (const e of lay.edges) {
    const p = lay.nodes.get(e.from), c = lay.nodes.get(e.to);
    assert.equal(c.y, p.y + 1, 'child one level below parent');
    if (c.node === p.node.left) assert.ok(c.x < p.x, 'left child is left of parent');
    else { assert.equal(c.node, p.node.right); assert.ok(c.x > p.x, 'right child is right of parent'); }
  }
  // in-order x ordering (strict, with at least half a unit between neighbours)
  const xs = inorderNodes(t).map((n) => lay.nodes.get(n.key).x);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 0.5 - 1e-9, 'x follows in-order order');
  // normalised extents
  assert.equal(Math.min(...all.map((p) => p.x)), 0);
  assert.ok(Math.abs(Math.max(...all.map((p) => p.x)) - lay.width) < 1e-9);
  assert.equal(lay.depth, bst.height(t));
  // parents with two children are centred over them
  for (const p of all) {
    if (p.node.left && p.node.right) {
      const l = lay.nodes.get(p.node.left.key).x, r = lay.nodes.get(p.node.right.key).x;
      assert.ok(Math.abs((l + r) / 2 - p.x) < 1e-9, 'parent centred');
    }
  }
  return lay;
}

test('empty and single node', () => {
  checkLayout(null);
  const lay = checkLayout(bst.fromKeys([5]));
  assert.deepEqual([lay.nodes.get(5).x, lay.nodes.get(5).y], [0, 0]);
});

test('perfect tree of 7 is compact and symmetric', () => {
  const lay = checkLayout(bst.fromKeys([50, 30, 70, 20, 40, 60, 80]));
  assert.equal(lay.width, 3);
  assert.deepEqual([20, 30, 40, 50, 60, 70, 80].map((k) => lay.nodes.get(k).x), [0, 0.5, 1, 1.5, 2, 2.5, 3]);
});

test('degenerate chains', () => {
  checkLayout(bst.fromKeys([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
  checkLayout(bst.fromKeys([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]));
  checkLayout(bst.fromKeys([10, 70, 20, 60, 30, 50, 40]));
});

test('a deep inner subtree never crosses its ancestor (where plain RT would)', () => {
  // left child 20 has a long right spine reaching under the root; root's right is a leaf.
  checkLayout(bst.fromKeys([50, 20, 60, 30, 40, 45, 48]));
});

test('random trees: no overlaps, parents above children, in-order x order', () => {
  const rng = mulberry32(2024);
  for (let r = 0; r < 300; r++) {
    const n = randInt(rng, 0, 60);
    checkLayout(bst.fromKeys(Array.from({ length: n }, () => randInt(rng, 0, 999))));
  }
});

test('generic accessors (for heaps / red-black trees)', () => {
  const t = { id: 'a', kids: [{ id: 'b', kids: [] }, { id: 'c', kids: [] }] };
  const lay = layoutTree(t, { key: (n) => n.id, left: (n) => n.kids[0] || null, right: (n) => n.kids[1] || null });
  assert.equal(lay.nodes.get('b').x, 0);
  assert.equal(lay.nodes.get('a').x, 0.5);
  assert.equal(lay.nodes.get('c').x, 1);
});

test('duplicate keys are reported, not silently overlapped', () => {
  const leaf = { key: 1, left: null, right: null };
  assert.throws(() => layoutTree({ key: 1, left: leaf, right: null }), /duplicate/);
});

test('default singleChildOffset is the BST look (explicit 0.5 gives the same layout)', () => {
  const rng = mulberry32(77);
  for (let r = 0; r < 50; r++) {
    const t = bst.fromKeys(Array.from({ length: randInt(rng, 0, 40) }, () => randInt(rng, 0, 999)));
    const a = layoutTree(t), b = layoutTree(t, {}, { singleChildOffset: 0.5 });
    assert.deepEqual([...a.nodes].map(([k, p]) => [k, p.x, p.y]), [...b.nodes].map(([k, p]) => [k, p.x, p.y]));
    assert.equal(a.width, b.width);
  }
});

test('singleChildOffset 0 (binary tries): only children straight below, still no overlaps', async () => {
  const lpm = await import('../../cs/algos/lpm.js');
  const acc = { key: (n) => n.key, left: (n) => n.zero, right: (n) => n.one };
  const rng = mulberry32(303);
  for (let r = 0; r < 120; r++) {
    let trie = lpm.emptyTrie();
    for (let i = randInt(rng, 0, 12); i > 0; i--) {
      const len = randInt(rng, 0, 32);
      const addr = ((randInt(rng, 0, 0xffff) * 0x10000 + randInt(rng, 0, 0xffff)) & lpm.maskOf(len)) >>> 0;
      trie = lpm.insert(trie, lpm.makePrefix(addr, len), 'h').result.trie;
    }
    const lay = layoutTree(trie, acc, { singleChildOffset: 0 });
    assert.equal(lay.nodes.size, lpm.countNodes(trie));
    const byDepth = new Map();
    for (const p of lay.nodes.values()) (byDepth.get(p.depth) || byDepth.set(p.depth, []).get(p.depth)).push(p.x);
    for (const xs of byDepth.values()) {
      xs.sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 1 - 1e-9, 'same-depth nodes >= 1 unit apart');
    }
    for (const p of lay.nodes.values()) {
      const n = p.node;
      if (n.zero && n.one) {
        assert.ok(lay.nodes.get(n.zero.key).x < p.x && lay.nodes.get(n.one.key).x > p.x, 'two children: left and right of parent');
      }
      if ((n.zero || n.one) && !(n.zero && n.one)) {
        const c = n.zero || n.one;
        if (!c.zero && !c.one) assert.equal(lay.nodes.get(c.key).x, p.x, 'a leaf only child sits straight below');
      }
    }
    assert.equal(Math.min(...[...lay.nodes.values()].map((p) => p.x)), 0);
  }
  // a pure chain stays vertical: width 0
  const chain = lpm.insert(lpm.emptyTrie(), lpm.parsePrefix('203.0.113.200/32'), 'h').result.trie;
  const lay = layoutTree(chain, acc, { singleChildOffset: 0 });
  assert.equal(lay.width, 0);
  assert.equal(lay.depth, 32);
});
