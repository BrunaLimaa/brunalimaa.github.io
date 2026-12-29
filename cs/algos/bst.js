/**
 * bst.js — unbalanced binary search tree, written as PURE functions (no DOM).
 *
 * Variant: CLRS 4th ed., ch. 12 (TREE-SEARCH, TREE-INSERT, TREE-DELETE with
 * TRANSPLANT, successor-based deletion). Trees are persistent and immutable:
 * every operation returns a NEW tree that shares unchanged subtrees with the old
 * one, so trace snapshots can never be mutated after the fact.
 *
 * Node shape: Object.freeze({ key: number, left: Node|null, right: Node|null })
 * The empty tree is `null`.
 *
 * Duplicate policy: the tree stores a SET of integer keys. Inserting a key that
 * is already present leaves the tree unchanged (the trace says so). Note that
 * CLRS's TREE-INSERT would instead send an equal key into the right subtree.
 *
 * Every operation returns { result, trace }:
 *   result: { tree, ...op-specific fields }
 *   trace:  frozen array of snapshots
 *           { tree, highlight: { nodes: {[key]: role}, edges: [[parent, child]], path: [key] },
 *             floating?: [{ key, anchor }], output?: number[], message: string }
 *   The last snapshot's tree is always structurally equal to result.tree.
 *
 * Highlight roles: 'current' | 'found' | 'new' | 'delete' | 'successor' |
 *                  'moved' | 'visited' | 'missing'
 */

export const MIN_KEY = 0;
export const MAX_KEY = 999;

const node = (key, left = null, right = null) => Object.freeze({ key, left, right });

/* ------------------------------------------------------------------ */
/* Small queries                                                       */
/* ------------------------------------------------------------------ */

export const size = (t) => (t ? 1 + size(t.left) + size(t.right) : 0);

/** Height in edges (CLRS ch. 12 convention). Empty tree: -1, single node: 0. */
export const height = (t) => (t ? 1 + Math.max(height(t.left), height(t.right)) : -1);

export function inorderKeys(t, out = []) {
  if (t) { inorderKeys(t.left, out); out.push(t.key); inorderKeys(t.right, out); }
  return out;
}

export function preorderKeys(t, out = []) {
  if (t) { out.push(t.key); preorderKeys(t.left, out); preorderKeys(t.right, out); }
  return out;
}

export function find(t, key) {
  while (t && t.key !== key) t = key < t.key ? t.left : t.right;
  return t;
}

export function minimum(t) {
  if (!t) return null;
  while (t.left) t = t.left;
  return t;
}

export function maximum(t) {
  if (!t) return null;
  while (t.right) t = t.right;
  return t;
}

/** True when every node satisfies the BST property against ALL its ancestors (strict: a set). */
export function isBST(t, lo = -Infinity, hi = Infinity) {
  if (!t) return true;
  if (!Number.isInteger(t.key) || t.key <= lo || t.key >= hi) return false;
  return isBST(t.left, lo, t.key) && isBST(t.right, t.key, hi);
}

export function equals(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.key === b.key && equals(a.left, b.left) && equals(a.right, b.right);
}

export function isValidKey(key) {
  return Number.isInteger(key) && key >= MIN_KEY && key <= MAX_KEY;
}

function assertKey(key) {
  if (!isValidKey(key)) throw new TypeError(`BST keys must be integers in [${MIN_KEY}, ${MAX_KEY}], got ${key}`);
}

/* ------------------------------------------------------------------ */
/* Silent builders (no trace)                                          */
/* ------------------------------------------------------------------ */

function insertSilent(t, key) {
  if (!t) return node(key);
  if (key === t.key) return t;
  return key < t.key ? node(t.key, insertSilent(t.left, key), t.right) : node(t.key, t.left, insertSilent(t.right, key));
}

/** Build a tree by inserting keys in the given order. Invalid keys are skipped, duplicates ignored. */
export function fromKeys(keys) {
  let t = null;
  for (const k of keys) if (isValidKey(k)) t = insertSilent(t, k);
  return t;
}

/** Remove the minimum of a non-empty subtree (the "TRANSPLANT(y, y.right)" step). */
function removeMin(t) {
  return t.left ? node(t.key, removeMin(t.left), t.right) : t.right;
}

/** Replace the subtree rooted at `key` by f(subtree). The key must exist. */
function replaceAt(t, key, f) {
  if (t.key === key) return f(t);
  return key < t.key ? node(t.key, replaceAt(t.left, key, f), t.right) : node(t.key, t.left, replaceAt(t.right, key, f));
}

/* ------------------------------------------------------------------ */
/* Trace helpers                                                       */
/* ------------------------------------------------------------------ */

function pathEdges(path) {
  const edges = [];
  for (let i = 1; i < path.length; i++) edges.push([path[i - 1], path[i]]);
  return edges;
}

function snap(tree, { nodes = {}, path = [], edges = pathEdges(path), floating, output, message }) {
  const s = { tree, highlight: Object.freeze({ nodes: Object.freeze({ ...nodes }), edges: Object.freeze(edges.map((e) => Object.freeze([...e]))), path: Object.freeze([...path]) }), message };
  if (floating) s.floating = Object.freeze(floating.map((f) => Object.freeze({ ...f })));
  if (output) s.output = Object.freeze([...output]);
  return Object.freeze(s);
}

const freezeResult = (result, trace) => Object.freeze({ result: Object.freeze(result), trace: Object.freeze(trace) });

/**
 * Walk down from the root comparing `key`, pushing one snapshot per comparison.
 * Returns { hit: Node|null, parent: Node|null, path: key[] }.
 */
function descend(t, key, trace, verb) {
  const path = [];
  let x = t, parent = null;
  while (x) {
    path.push(x.key);
    if (key === x.key) return { hit: x, parent, path };
    const goLeft = key < x.key;
    const child = goLeft ? x.left : x.right;
    const dir = goLeft ? 'left' : 'right';
    const where = child ? `go ${dir} to ${child.key}` : `the ${dir} link of ${x.key} is empty`;
    trace.push(snap(t, {
      nodes: { [x.key]: 'current' }, path,
      message: `${verb} ${key}: ${key} ${goLeft ? '<' : '>'} ${x.key}, so ${where}.`,
    }));
    parent = x;
    x = child;
  }
  return { hit: null, parent, path };
}

/* ------------------------------------------------------------------ */
/* Operations                                                          */
/* ------------------------------------------------------------------ */

/** TREE-SEARCH. result: { tree, found: boolean, path: key[] } */
export function search(t, key) {
  assertKey(key);
  const trace = [];
  if (!t) {
    trace.push(snap(t, { message: `Search ${key}: the tree is empty, so ${key} is not in it.` }));
    return freezeResult({ tree: t, found: false, path: [] }, trace);
  }
  const { hit, path } = descend(t, key, trace, 'Search');
  if (hit) {
    trace.push(snap(t, { nodes: { [key]: 'found' }, path, message: `Search ${key}: found it after ${path.length} comparison${path.length === 1 ? '' : 's'} (depth ${path.length - 1}).` }));
  } else {
    trace.push(snap(t, { nodes: { [path[path.length - 1]]: 'missing' }, path, message: `Search ${key}: reached an empty link, so ${key} is not in the tree (${path.length} comparison${path.length === 1 ? '' : 's'}).` }));
  }
  return freezeResult({ tree: t, found: !!hit, path }, trace);
}

/** TREE-INSERT. result: { tree, inserted: boolean } */
export function insert(t, key) {
  assertKey(key);
  const trace = [];
  if (!t) {
    const tree = node(key);
    trace.push(snap(tree, { nodes: { [key]: 'new' }, path: [key], message: `Insert ${key}: the tree is empty, so ${key} becomes the root.` }));
    return freezeResult({ tree, inserted: true }, trace);
  }
  const { hit, parent, path } = descend(t, key, trace, 'Insert');
  if (hit) {
    trace.push(snap(t, { nodes: { [key]: 'found' }, path, message: `Insert ${key}: ${key} is already in the tree. This lab stores a set, so nothing changes.` }));
    return freezeResult({ tree: t, inserted: false }, trace);
  }
  const tree = insertSilent(t, key);
  const side = key < parent.key ? 'left' : 'right';
  trace.push(snap(tree, { nodes: { [key]: 'new' }, path: [...path, key], message: `Insert ${key}: attach ${key} as the ${side} child of ${parent.key}. New keys always become leaves.` }));
  return freezeResult({ tree, inserted: true }, trace);
}

/**
 * TREE-DELETE (CLRS 4e §12.3), successor-based.
 * result: { tree, deleted: boolean, case: 'missing'|'leaf'|'right-only'|'left-only'|'successor-is-child'|'successor-deeper' }
 */
export function remove(t, key) {
  assertKey(key);
  const trace = [];
  if (!t) {
    trace.push(snap(t, { message: `Delete ${key}: the tree is empty, nothing to delete.` }));
    return freezeResult({ tree: t, deleted: false, case: 'missing' }, trace);
  }
  const { hit: z, path } = descend(t, key, trace, 'Delete');
  if (!z) {
    trace.push(snap(t, { nodes: { [path[path.length - 1]]: 'missing' }, path, message: `Delete ${key}: reached an empty link, so ${key} is not in the tree. Nothing changes.` }));
    return freezeResult({ tree: t, deleted: false, case: 'missing' }, trace);
  }
  const parentKey = path.length > 1 ? path[path.length - 2] : null;
  const spot = parentKey === null ? 'the root' : `${parentKey}'s ${key < parentKey ? 'left' : 'right'} child`;

  // Case 1: no children.
  if (!z.left && !z.right) {
    trace.push(snap(t, { nodes: { [key]: 'delete' }, path, message: `Delete ${key}: found it. ${key} is a leaf (no children), so it can simply be removed.` }));
    const tree = replaceAt(t, key, () => null);
    trace.push(snap(tree, { nodes: parentKey === null ? {} : { [parentKey]: 'current' }, path: path.slice(0, -1), message: `Delete ${key}: removed. ${parentKey === null ? 'The tree is now empty.' : `${parentKey}'s link now points to nothing.`}` }));
    return freezeResult({ tree, deleted: true, case: 'leaf' }, trace);
  }

  // Case 2: exactly one child -> TRANSPLANT(z, child).
  if (!z.left || !z.right) {
    const child = z.left || z.right;
    const which = z.left ? 'left' : 'right';
    const missing = z.left ? 'right' : 'left';
    trace.push(snap(t, { nodes: { [key]: 'delete', [child.key]: 'moved' }, path, edges: [...pathEdges(path), [key, child.key]], message: `Delete ${key}: found it. ${key} has no ${missing} child, so its ${which} child ${child.key} (with its whole subtree) moves up into ${key}'s place (TRANSPLANT).` }));
    const tree = replaceAt(t, key, () => child);
    trace.push(snap(tree, { nodes: { [child.key]: 'moved' }, path: [...path.slice(0, -1), child.key], message: `Delete ${key}: done. ${child.key} is now ${spot}.` }));
    return freezeResult({ tree, deleted: true, case: z.left ? 'left-only' : 'right-only' }, trace);
  }

  // Case 3: two children -> successor y = TREE-MINIMUM(z.right).
  trace.push(snap(t, { nodes: { [key]: 'delete' }, path, message: `Delete ${key}: found it. ${key} has two children, so it is replaced by its successor: the smallest key in its right subtree.` }));
  const succPath = [];
  let y = z.right;
  succPath.push(y.key);
  trace.push(snap(t, { nodes: { [key]: 'delete', [y.key]: 'current' }, path: [...path, y.key], message: `Delete ${key}: step into the right subtree of ${key}, at ${y.key}.` }));
  while (y.left) {
    const from = y.key;
    y = y.left;
    succPath.push(y.key);
    trace.push(snap(t, { nodes: { [key]: 'delete', [y.key]: 'current' }, path: [...path, ...succPath], message: `Delete ${key}: ${from} has a left child, keep going left to ${y.key}.` }));
  }
  const fullPath = [...path, ...succPath];
  trace.push(snap(t, { nodes: { [key]: 'delete', [y.key]: 'successor' }, path: fullPath, message: `Delete ${key}: ${y.key} has no left child, so ${y.key} is the successor of ${key}. (A successor found this way never has a left child.)` }));

  const replacement = (zz) => node(y.key, zz.left, removeMin(zz.right));
  if (y === z.right) {
    const tree = replaceAt(t, key, replacement);
    trace.push(snap(t, { nodes: { [key]: 'delete', [y.key]: 'successor' }, path: fullPath, edges: [...pathEdges(fullPath), [key, z.left.key]], message: `Delete ${key}: the successor ${y.key} is ${key}'s own right child, so ${y.key} moves straight up into ${key}'s place, keeps its right subtree and adopts ${key}'s left subtree (rooted at ${z.left.key}).` }));
    trace.push(snap(tree, { nodes: { [y.key]: 'moved' }, path: [...path.slice(0, -1), y.key], message: `Delete ${key}: done. ${y.key} is now ${spot}, and in-order order is preserved.` }));
    return freezeResult({ tree, deleted: true, case: 'successor-is-child' }, trace);
  }

  // y is deeper: TRANSPLANT(y, y.right), then y takes z's right subtree, then TRANSPLANT(z, y).
  const yParent = succPath[succPath.length - 2];
  const x = y.right;
  const detached = replaceAt(t, key, (zz) => node(zz.key, zz.left, removeMin(zz.right)));
  trace.push(snap(detached, {
    nodes: { [key]: 'delete', [y.key]: 'successor', ...(x ? { [x.key]: 'moved' } : {}) },
    path: [...path, ...succPath.slice(0, -1)],
    floating: [{ key: y.key, anchor: key }],
    message: `Delete ${key}: lift ${y.key} out first. ${x ? `Its right child ${x.key} moves up to become ${yParent}'s left child` : `${yParent}'s left link becomes empty`} (TRANSPLANT(${y.key}, ${y.key}.right)).`,
  }));
  const tree = replaceAt(t, key, replacement);
  trace.push(snap(tree, { nodes: { [y.key]: 'moved' }, path: [...path.slice(0, -1), y.key], message: `Delete ${key}: ${y.key} takes ${key}'s place (${spot}) and adopts both of ${key}'s subtrees. Done, in-order order is preserved.` }));
  return freezeResult({ tree, deleted: true, case: 'successor-deeper' }, trace);
}

/** INORDER-TREE-WALK. result: { tree, keys } — keys come out in sorted order. */
export function inorder(t) {
  const trace = [];
  const output = [];
  const visited = {};
  if (!t) {
    trace.push(snap(t, { output, message: 'In-order walk: the tree is empty, so the output is empty.' }));
    return freezeResult({ tree: t, keys: [] }, trace);
  }
  trace.push(snap(t, { nodes: { [t.key]: 'current' }, path: [t.key], output, message: `In-order walk: for every node, first walk its left subtree, then visit the node, then walk its right subtree. Start at the root ${t.key}.` }));
  const walk = (x, ancestors) => {
    if (!x) return;
    const path = [...ancestors, x.key];
    walk(x.left, path);
    output.push(x.key);
    visited[x.key] = 'visited';
    trace.push(snap(t, {
      nodes: { ...visited, [x.key]: 'current' }, path, output,
      message: `In-order walk: ${x.left ? `left subtree of ${x.key} is done, ` : `${x.key} has no left subtree, `}visit ${x.key}. Output: ${output.join(', ')}.`,
    }));
    walk(x.right, path);
  };
  walk(t, []);
  trace.push(snap(t, { nodes: { ...visited }, output, message: `In-order walk: done. The output ${output.join(', ')} is in sorted order.` }));
  return freezeResult({ tree: t, keys: [...output] }, trace);
}

/** Dispatch by name, handy for labs. */
export const OPS = Object.freeze({ insert, remove, search, inorder });
