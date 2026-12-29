import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as bst from '../../cs/algos/bst.js';
import { mulberry32, randInt, shuffle } from '../helpers/prng.js';

const ROLES = new Set(['current', 'found', 'new', 'delete', 'successor', 'moved', 'visited', 'missing']);

function keysInTree(t, out = new Set()) {
  if (t) { out.add(t.key); keysInTree(t.left, out); keysInTree(t.right, out); }
  return out;
}

function isDeepFrozen(t) {
  return !t || (Object.isFrozen(t) && isDeepFrozen(t.left) && isDeepFrozen(t.right));
}

/** Every snapshot is a valid BST, frozen, has a message, and highlights only existing keys. */
function checkTrace(trace, finalTree) {
  assert.ok(Array.isArray(trace) && trace.length > 0, 'trace is non-empty');
  assert.ok(Object.isFrozen(trace), 'trace array is frozen');
  for (const [i, s] of trace.entries()) {
    assert.ok(Object.isFrozen(s), `snapshot ${i} frozen`);
    assert.ok(isDeepFrozen(s.tree), `snapshot ${i} tree frozen`);
    assert.ok(bst.isBST(s.tree), `snapshot ${i} is a valid BST`);
    assert.equal(typeof s.message, 'string');
    assert.ok(s.message.length > 10, `snapshot ${i} has a real message`);
    const present = keysInTree(s.tree);
    const floating = new Set((s.floating || []).map((f) => f.key));
    for (const f of s.floating || []) {
      assert.ok(!present.has(f.key), 'a floating node is not also in the tree');
      assert.ok(present.has(f.anchor), 'a floating node anchors to a node in the tree');
    }
    for (const [k, role] of Object.entries(s.highlight.nodes)) {
      assert.ok(ROLES.has(role), `known role ${role}`);
      assert.ok(present.has(Number(k)) || floating.has(Number(k)), `highlighted key ${k} exists in snapshot ${i}`);
    }
    for (const k of s.highlight.path) assert.ok(present.has(k) || floating.has(k), `path key ${k} exists`);
    for (const [a, b] of s.highlight.edges) {
      const parent = bst.find(s.tree, a);
      assert.ok(parent && (parent.left?.key === b || parent.right?.key === b), `highlighted edge ${a}->${b} exists in snapshot ${i}`);
    }
  }
  const last = trace[trace.length - 1];
  assert.ok(bst.equals(last.tree, finalTree), 'last snapshot equals the result tree');
  assert.equal(last.floating, undefined, 'nothing is left floating at the end');
}

describe('BST basics', () => {
  test('empty tree conventions', () => {
    assert.equal(bst.size(null), 0);
    assert.equal(bst.height(null), -1);
    assert.deepEqual(bst.inorderKeys(null), []);
    assert.ok(bst.isBST(null));
  });

  test('fromKeys and height of balanced vs sorted insertion order', () => {
    const balanced = bst.fromKeys([50, 30, 70, 20, 40, 60, 80]);
    assert.equal(bst.height(balanced), 2);
    const chain = bst.fromKeys([10, 20, 30, 40, 50, 60, 70]);
    assert.equal(bst.height(chain), 6, 'sorted insertion makes a chain of height n-1');
    assert.deepEqual(bst.inorderKeys(chain), [10, 20, 30, 40, 50, 60, 70]);
  });

  test('preorder round-trips the exact shape (used for URL state)', () => {
    const rng = mulberry32(7);
    for (let r = 0; r < 50; r++) {
      const t = bst.fromKeys(Array.from({ length: randInt(rng, 0, 30) }, () => randInt(rng, 0, 999)));
      assert.ok(bst.equals(bst.fromKeys(bst.preorderKeys(t)), t));
    }
  });

  test('isBST checks against all ancestors, not just the parent', () => {
    // 20 is the right child of 10 (fine locally) but sits in 15's left subtree: invalid.
    const bad = Object.freeze({ key: 15, left: Object.freeze({ key: 10, left: null, right: Object.freeze({ key: 20, left: null, right: null }) }), right: null });
    assert.equal(bst.isBST(bad), false);
  });

  test('invalid keys are rejected', () => {
    for (const k of [-1, 1000, 1.5, NaN, '5', null]) {
      assert.throws(() => bst.insert(null, k), TypeError);
      assert.throws(() => bst.remove(null, k), TypeError);
      assert.throws(() => bst.search(null, k), TypeError);
    }
  });
});

describe('duplicates policy: the tree is a set', () => {
  test('inserting an existing key leaves the tree unchanged and says so', () => {
    const t = bst.fromKeys([50, 30, 70]);
    const { result, trace } = bst.insert(t, 30);
    assert.equal(result.inserted, false);
    assert.equal(result.tree, t, 'same object: nothing was copied');
    assert.match(trace[trace.length - 1].message, /already in the tree/);
    checkTrace(trace, result.tree);
  });
  test('fromKeys ignores duplicates', () => {
    assert.deepEqual(bst.inorderKeys(bst.fromKeys([5, 3, 5, 3, 8])), [3, 5, 8]);
  });
});

describe('search', () => {
  test('hit and miss, with comparison path', () => {
    const t = bst.fromKeys([50, 30, 70, 20, 40]);
    const hit = bst.search(t, 40);
    assert.equal(hit.result.found, true);
    assert.deepEqual(hit.result.path, [50, 30, 40]);
    checkTrace(hit.trace, t);
    const miss = bst.search(t, 45);
    assert.equal(miss.result.found, false);
    assert.deepEqual(miss.result.path, [50, 30, 40]);
    checkTrace(miss.trace, t);
    checkTrace(bst.search(null, 1).trace, null);
  });
});

describe('delete: every CLRS case', () => {
  // 50 / (30: 20, 40(35,_)), (70: 60(_,65), 80)
  const base = bst.fromKeys([50, 30, 70, 20, 40, 60, 80, 35, 65]);
  const cases = [
    [20, 'leaf'],
    [40, 'left-only'],
    [60, 'right-only'],
    [70, 'successor-is-child'],
    [30, 'successor-deeper'],
    [50, 'successor-deeper'],
    [99, 'missing'],
  ];
  for (const [key, kind] of cases) {
    test(`delete ${key} -> ${kind}`, () => {
      const { result, trace } = bst.remove(base, key);
      assert.equal(result.case, kind);
      assert.equal(result.deleted, kind !== 'missing');
      const expected = bst.inorderKeys(base).filter((k) => k !== key);
      assert.deepEqual(bst.inorderKeys(result.tree), expected);
      checkTrace(trace, result.tree);
      assert.ok(isDeepFrozen(base) && bst.size(base) === 9, 'input tree untouched');
    });
  }

  test('two-child delete puts the successor in z\'s place (CLRS: y replaces z)', () => {
    const { result, trace } = bst.remove(base, 50);
    assert.equal(result.tree.key, 60, 'successor of 50 is 60');
    assert.equal(result.tree.right.key, 70);
    assert.equal(result.tree.right.left.key, 65, "successor's right child moved up (TRANSPLANT(y, y.right))");
    assert.ok(trace.some((s) => s.floating?.length), 'the deeper-successor case shows y lifted out');
    assert.ok(trace.some((s) => s.highlight.nodes[60] === 'successor'));
  });

  test('successor-is-child keeps y.right and adopts z.left', () => {
    const t = bst.fromKeys([50, 30, 70, 20, 40, 80]);
    const { result } = bst.remove(t, 30);
    assert.equal(result.case, 'successor-is-child');
    const y = bst.find(result.tree, 40);
    assert.equal(y.left.key, 20);
    assert.equal(result.tree.left.key, 40);
  });

  test('deleting the root of a single-node tree yields the empty tree', () => {
    const { result, trace } = bst.remove(bst.fromKeys([5]), 5);
    assert.equal(result.tree, null);
    checkTrace(trace, null);
  });
});

describe('in-order walk', () => {
  test('outputs sorted keys, one visit frame per node', () => {
    const rng = mulberry32(3);
    const keys = shuffle(rng, Array.from({ length: 20 }, (_, i) => i * 7));
    const t = bst.fromKeys(keys);
    const { result, trace } = bst.inorder(t);
    assert.deepEqual(result.keys, [...keys].sort((a, b) => a - b));
    checkTrace(trace, t);
    assert.deepEqual(trace[trace.length - 1].output, result.keys);
    const outs = trace.map((s) => s.output.length);
    for (let i = 1; i < outs.length; i++) assert.ok(outs[i] >= outs[i - 1], 'output only grows');
  });
});

describe('property test: random operation sequences vs a sorted-set reference', () => {
  for (const seed of [1, 2, 3, 42, 1234, 99991]) {
    test(`seed ${seed}`, () => {
      const rng = mulberry32(seed);
      let t = null;
      const ref = new Set();
      const seen = new Set();
      for (let step = 0; step < 400; step++) {
        const r = rng();
        const key = randInt(rng, 0, 60); // small range -> many duplicates & hits
        let out;
        if (r < 0.5) {
          out = bst.insert(t, key);
          assert.equal(out.result.inserted, !ref.has(key));
          ref.add(key);
        } else if (r < 0.85) {
          out = bst.remove(t, key);
          assert.equal(out.result.deleted, ref.has(key));
          seen.add(out.result.case);
          ref.delete(key);
        } else {
          out = bst.search(t, key);
          assert.equal(out.result.found, ref.has(key));
        }
        checkTrace(out.trace, out.result.tree);
        t = out.result.tree;
        assert.ok(bst.isBST(t), 'BST invariant after every operation');
        assert.deepEqual(bst.inorderKeys(t), [...ref].sort((a, b) => a - b), 'matches the sorted-set reference');
        assert.equal(bst.size(t), ref.size);
        assert.ok(bst.height(t) >= (ref.size ? Math.floor(Math.log2(ref.size)) : -1), 'height never beats floor(lg n)');
        assert.ok(bst.height(t) <= ref.size - 1);
      }
      for (const kind of ['leaf', 'left-only', 'right-only', 'successor-is-child', 'successor-deeper', 'missing']) {
        assert.ok(seen.has(kind), `delete case ${kind} exercised`);
      }
    });
  }
});
