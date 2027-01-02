/**
 * lpm.js — IPv4 longest-prefix match, written as PURE functions (no DOM).
 *
 * Addresses are unsigned 32-bit integers (0 … 2^32 − 1). JavaScript's bitwise operators
 * work on SIGNED 32-bit values, so every result that can have the top bit set is passed
 * through `>>> 0` to turn it back into an unsigned number. Shifts are taken mod 32 in
 * JavaScript (`x << 32 === x`), so the /0 mask is special-cased in maskOf().
 *
 * Parsing policy (strict on purpose; every rule has a test):
 *   - Addresses are exactly four decimal numbers 0–255 separated by dots. No shorthand
 *     ("10.1"), no hex, no spaces inside, and NO LEADING ZEROS ("010"): some C-library
 *     parsers (inet_aton) read a leading 0 as octal, so "010" would be 8 there and 10
 *     here. Rejecting it removes the ambiguity. A lone "0" is fine.
 *   - Prefixes are "a.b.c.d/len" with 0 ≤ len ≤ 32 (no leading zeros in len either).
 *   - Host bits: a prefix whose address has 1-bits after the first `len` bits
 *     (e.g. 10.1.2.3/16) is NOT canonical. parsePrefix() rejects it by default and puts
 *     the canonical form (10.1.0.0/16) in `error.suggestion`; with { strict: false } it
 *     clears the host bits instead. The lab uses the strict mode.
 *   - Next hops are 1–16 characters from [A-Za-z0-9._:-] (interface names like eth0 or
 *     addresses like 198.51.100.1); no spaces, so a table line is "prefix next-hop".
 *
 * Table policy: one route per prefix. Inserting a prefix that is already present REPLACES
 * its next hop (result.replaced holds the old one). Bits are numbered 1–32 from the left
 * (most significant) in messages; bitAt() takes a 0-based index.
 *
 * Binary (unibit) trie: persistent and immutable, so trace snapshots never change.
 *   Node: Object.freeze({ key: 'n' + bits, bits, route: Route|null, zero: Node|null, one: Node|null })
 *   `bits` is the path from the root ('' for the root), so every node stands for the prefix
 *   "those bits, then anything": node '00001010' is 10.0.0.0/8. The trie is never null: an
 *   empty table is a root with no route and no children. Invariant (checked by isValidTrie):
 *   apart from the root, every node holds a route or has a child (delete prunes the rest).
 *
 * Operations return { result, trace }. Trace frames are frozen snapshots
 *   { trie, highlight: { nodes: {[key]: role}, edges: [[parentKey, childKey]], path: [key], best: prefixString|null },
 *     probe?: { addr, bit, read, best, compare? }, scan?: { index, matched }, message }
 * and the last frame's trie equals result.trie (or the input trie for lookups).
 * Roles: 'current' | 'best' | 'found' | 'missing' | 'new' | 'delete' | 'visited'
 */

export const W = 32;
export const MAX_NEXT_HOP = 16;
const ALL = 0xffffffff;

export class LpmError extends Error {
  constructor(message, { suggestion } = {}) {
    super(message);
    this.name = 'LpmError';
    if (suggestion) this.suggestion = suggestion;
  }
}

/* ------------------------------------------------------------------ */
/* Addresses, masks, prefixes                                          */
/* ------------------------------------------------------------------ */

export const isAddress = (n) => Number.isInteger(n) && n >= 0 && n <= ALL;

function assertAddress(n) {
  if (!isAddress(n)) throw new TypeError(`An IPv4 address must be an integer in [0, 2^32 − 1], got ${n}`);
}

/** "192.0.2.1" → 3221225985. Throws LpmError with a readable message on bad input. */
export function parseIPv4(input) {
  if (typeof input !== 'string') throw new LpmError('An IPv4 address is written as text, like 192.0.2.1.');
  const s = input.trim();
  if (s === '') throw new LpmError('Type an IPv4 address, like 192.0.2.1.');
  const parts = s.split('.');
  if (parts.length !== 4) throw new LpmError(`“${s}” is not an IPv4 address: it needs exactly four numbers separated by dots, like 192.0.2.1.`);
  let n = 0;
  for (const p of parts) {
    if (p === '') throw new LpmError(`“${s}” has an empty part between dots.`);
    if (!/^\d+$/.test(p)) throw new LpmError(`“${p}” in “${s}” is not a decimal number from 0 to 255.`);
    if (p.length > 1 && p[0] === '0') {
      throw new LpmError(`“${p}” has a leading zero. Some parsers read that as octal, so this lab rejects it: write ${parseInt(p, 10)} instead.`);
    }
    const v = Number(p);
    if (v > 255) throw new LpmError(`${p} is too big: each part of an IPv4 address is one byte, 0 to 255.`);
    n = n * 256 + v;
  }
  return n >>> 0;
}

export function formatIPv4(n) {
  assertAddress(n);
  return `${n >>> 24}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}

/** Netmask with `len` leading 1-bits. maskOf(0) = 0 (a shift by 32 would be a shift by 0 in JS). */
export function maskOf(len) {
  if (!Number.isInteger(len) || len < 0 || len > W) throw new TypeError(`prefix length must be an integer 0–32, got ${len}`);
  return len === 0 ? 0 : (ALL << (W - len)) >>> 0;
}

export const netmask = (len) => formatIPv4(maskOf(len));

/** Bit `i` (0-based from the most significant bit) of an address: 0 or 1. */
export const bitAt = (addr, i) => (addr >>> (W - 1 - i)) & 1;

/** The first `len` bits as a '0'/'1' string. */
export function toBits(addr, len = W) {
  assertAddress(addr);
  return addr.toString(2).padStart(W, '0').slice(0, len);
}

/** '0101' (at most 32 bits) → the address whose first bits are those, rest 0. */
export function bitsToAddress(bits) {
  if (!/^[01]{0,32}$/.test(bits)) throw new TypeError(`not a bit string: ${bits}`);
  return bits.length ? parseInt(bits.padEnd(W, '0'), 2) >>> 0 : 0;
}

/** Group a bit string in bytes for reading: '0000101000000001' → '00001010 00000001'. */
export const groupBits = (bits) => (bits.match(/.{1,8}/g) || []).join(' ');

export const isCanonical = (addr, len) => ((addr & maskOf(len)) >>> 0) === addr;

export function makePrefix(addr, len) {
  assertAddress(addr);
  const m = maskOf(len);
  if (((addr & m) >>> 0) !== addr) throw new LpmError(`${formatIPv4(addr)}/${len} has host bits set.`, { suggestion: `${formatIPv4((addr & m) >>> 0)}/${len}` });
  return Object.freeze({ addr, len });
}

/**
 * "10.1.0.0/16" → frozen { addr, len }.
 * strict (default): host bits set → LpmError with .suggestion = canonical form.
 * strict: false:   host bits are cleared instead.
 */
export function parsePrefix(input, { strict = true } = {}) {
  if (typeof input !== 'string') throw new LpmError('A prefix is written as text, like 10.0.0.0/8.');
  const s = input.trim();
  if (s === '') throw new LpmError('Type a prefix, like 10.0.0.0/8.');
  const parts = s.split('/');
  if (parts.length === 1) {
    const addr = parseIPv4(s);
    throw new LpmError(`“${s}” has no prefix length. Add “/len”: for example ${formatIPv4(addr)}/32 for this one address.`, { suggestion: `${formatIPv4(addr)}/32` });
  }
  if (parts.length !== 2) throw new LpmError(`“${s}” has more than one “/”. Write a prefix as address/length, like 10.0.0.0/8.`);
  const [a, l] = parts;
  if (!/^(0|[1-9]\d?)$/.test(l) || Number(l) > W) throw new LpmError(`“/${l}” is not a prefix length: use a whole number from 0 to 32${/^0\d/.test(l) ? ' without a leading zero' : ''}.`);
  const len = Number(l);
  const addr = parseIPv4(a);
  const canon = (addr & maskOf(len)) >>> 0;
  if (canon !== addr) {
    const fix = `${formatIPv4(canon)}/${len}`;
    if (strict) {
      throw new LpmError(`${formatIPv4(addr)}/${len} has host bits set: only the first ${len} bit${len === 1 ? '' : 's'} may be 1. Its network is ${fix}.`, { suggestion: fix });
    }
    return Object.freeze({ addr: canon, len });
  }
  return Object.freeze({ addr, len });
}

export const formatPrefix = (p) => `${formatIPv4(p.addr)}/${p.len}`;
export const prefixBits = (p) => toBits(p.addr, p.len);
export const prefixEquals = (p, q) => p.addr === q.addr && p.len === q.len;
/** Does the prefix cover this address? (the first p.len bits agree) */
export const matches = (p, addr) => ((addr & maskOf(p.len)) >>> 0) === p.addr;
/** Number of addresses a prefix covers: 2^(32 − len). */
export const prefixSize = (p) => 2 ** (W - p.len);
export const lastAddress = (p) => (p.addr | ~maskOf(p.len)) >>> 0;

/** 0-based index of the first bit where the address and the prefix differ, or -1 if it matches. */
export function firstDifference(p, addr) {
  const x = ((addr ^ p.addr) & maskOf(p.len)) >>> 0;
  return x === 0 ? -1 : Math.clz32(x);
}

export function parseNextHop(input) {
  const s = typeof input === 'string' ? input.trim() : '';
  if (s === '') throw new LpmError('Give the route a next hop, like eth1 or 198.51.100.1.');
  if (s.length > MAX_NEXT_HOP) throw new LpmError(`Next hop names are at most ${MAX_NEXT_HOP} characters here.`);
  if (!/^[A-Za-z0-9._:-]+$/.test(s)) throw new LpmError(`“${s}” is not a next hop this lab accepts: use letters, digits and . _ : - (no spaces), like eth1.`);
  return s;
}

export function makeRoute(prefix, nextHop) {
  return Object.freeze({ prefix: makePrefix(prefix.addr, prefix.len), nextHop: parseNextHop(nextHop) });
}

export const routeKey = (r) => formatPrefix(r.prefix);
export const formatRoute = (r) => `${formatPrefix(r.prefix)} → ${r.nextHop}`;

/* ------------------------------------------------------------------ */
/* Reference: brute-force longest match over a table                   */
/* ------------------------------------------------------------------ */

/** The matching route with the longest prefix, or null. (Prefixes are unique, so no ties.) */
export function longestMatch(routes, addr) {
  assertAddress(addr);
  let best = null;
  for (const r of routes) if (matches(r.prefix, addr) && (!best || r.prefix.len > best.prefix.len)) best = r;
  return best;
}

/* ------------------------------------------------------------------ */
/* Trie basics                                                         */
/* ------------------------------------------------------------------ */

const mk = (bits, route = null, zero = null, one = null) => Object.freeze({ key: `n${bits}`, bits, route, zero, one });
const ROOT = mk('');
export const emptyTrie = () => ROOT;
export const keyOfBits = (bits) => `n${bits}`;
export const childOf = (node, b) => (b === 1 || b === '1' ? node.one : node.zero);
/** The prefix a node stands for (its bits, then anything). */
export const nodePrefix = (node) => Object.freeze({ addr: bitsToAddress(node.bits), len: node.bits.length });
export const nodeName = (node) => formatPrefix(nodePrefix(node));

export function findNode(trie, bits) {
  let n = trie;
  for (let i = 0; n && i < bits.length; i++) n = childOf(n, bits[i]);
  return n || null;
}

export function countNodes(t) { return t ? 1 + countNodes(t.zero) + countNodes(t.one) : 0; }
/** Deepest node's bit depth (root = 0). */
export function trieDepth(t) { return t ? Math.max(t.bits.length, trieDepth(t.zero), trieDepth(t.one)) : -1; }

/** Routes in trie pre-order: sorted by address, shorter prefix first for equal starts. */
export function routesOf(t, out = []) {
  if (!t) return out;
  if (t.route) out.push(t.route);
  routesOf(t.zero, out);
  routesOf(t.one, out);
  return out;
}

export function stats(trie) {
  const routes = routesOf(trie).length;
  return Object.freeze({ routes, nodes: countNodes(trie), depth: trieDepth(trie) });
}

export function equals(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.bits !== b.bits) return false;
  if (!!a.route !== !!b.route) return false;
  if (a.route && (!prefixEquals(a.route.prefix, b.route.prefix) || a.route.nextHop !== b.route.nextHop)) return false;
  return equals(a.zero, b.zero) && equals(a.one, b.one);
}

/** Structure checks: keys, child bits, routes at the right node, no useless (empty) leaves. */
export function isValidTrie(t, { allowEmptyLeaves = false } = {}) {
  if (!t || t.bits !== '') return false;
  const ok = (n) => {
    if (!Object.isFrozen(n) || n.key !== `n${n.bits}` || n.bits.length > W) return false;
    if (n.route && (n.route.prefix.len !== n.bits.length || prefixBits(n.route.prefix) !== n.bits)) return false;
    if (!allowEmptyLeaves && n.bits !== '' && !n.route && !n.zero && !n.one) return false;
    if (n.zero && (n.zero.bits !== `${n.bits}0` || !ok(n.zero))) return false;
    if (n.one && (n.one.bits !== `${n.bits}1` || !ok(n.one))) return false;
    return true;
  };
  return ok(t);
}

/* ------------------------------------------------------------------ */
/* Silent builders (no trace)                                          */
/* ------------------------------------------------------------------ */

/** Rebuild the path to `bits`, creating missing nodes, and replace the target node by f(node). */
function setAt(node, bits, i, f) {
  if (i === bits.length) return f(node);
  const b = bits[i];
  const child = childOf(node, b) || mk(bits.slice(0, i + 1));
  const next = setAt(child, bits, i + 1, f);
  return b === '0' ? mk(node.bits, node.route, next, node.one) : mk(node.bits, node.route, node.zero, next);
}

const withRoute = (route) => (n) => mk(n.bits, route, n.zero, n.one);

function insertSilent(trie, route) {
  return setAt(trie, prefixBits(route.prefix), 0, withRoute(route));
}

/** Remove the route at `bits` and prune nodes that end up with no route and no children. */
function removeAt(node, bits, i) {
  if (i === bits.length) {
    if (!node.route) return node;
    return node.zero || node.one || node.bits === '' ? mk(node.bits, null, node.zero, node.one) : null;
  }
  const b = bits[i];
  const child = childOf(node, b);
  if (!child) return node;
  const next = removeAt(child, bits, i + 1);
  if (next === child) return node;
  const n = b === '0' ? mk(node.bits, node.route, next, node.one) : mk(node.bits, node.route, node.zero, next);
  return !n.route && !n.zero && !n.one && n.bits !== '' ? null : n;
}

function removeSilent(trie, prefix) {
  return removeAt(trie, prefixBits(prefix), 0) || ROOT;
}

/** Build a trie from routes in order. Later duplicates replace earlier ones. */
export function fromTable(routes) {
  let t = ROOT;
  for (const r of routes) t = insertSilent(t, r);
  return t;
}

/** Table-level helpers that keep the user's order (used by the lab's table panel). */
export function tableInsert(routes, route) {
  const i = routes.findIndex((r) => prefixEquals(r.prefix, route.prefix));
  if (i < 0) return Object.freeze([...routes, route]);
  const next = [...routes];
  next[i] = route;
  return Object.freeze(next);
}
export function tableRemove(routes, prefix) {
  return Object.freeze(routes.filter((r) => !prefixEquals(r.prefix, prefix)));
}

/* ------------------------------------------------------------------ */
/* Text import / export: one "prefix next-hop" per line                */
/* ------------------------------------------------------------------ */

/**
 * Lines "10.0.0.0/8 eth1" (also "10.0.0.0/8 via eth1" or "10.0.0.0/8 -> eth1").
 * Blank lines and lines starting with # are ignored. Bad lines are reported, not fatal.
 * A prefix given twice keeps the later next hop (same as insert).
 * → { routes, errors: [{ line, text, message }] }
 */
export function parseTable(text, { max = Infinity } = {}) {
  let routes = Object.freeze([]);
  const errors = [];
  String(text ?? '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    const words = line.split(/\s+/).filter((w) => !['via', '->', '→'].includes(w.toLowerCase()));
    try {
      if (words.length !== 2) throw new LpmError('expected “prefix next-hop”, like “10.0.0.0/8 eth1”.');
      const route = Object.freeze({ prefix: parsePrefix(words[0]), nextHop: parseNextHop(words[1]) });
      const exists = routes.some((r) => prefixEquals(r.prefix, route.prefix));
      if (!exists && routes.length >= max) throw new LpmError(`the table is full (at most ${max} routes).`);
      routes = tableInsert(routes, route);
    } catch (err) {
      if (!(err instanceof LpmError)) throw err;
      errors.push(Object.freeze({ line: i + 1, text: raw.trim(), message: err.message, suggestion: err.suggestion }));
    }
  });
  return Object.freeze({ routes, errors: Object.freeze(errors) });
}

export const formatTable = (routes) => routes.map((r) => `${formatPrefix(r.prefix)} ${r.nextHop}`).join('\n');

/* ------------------------------------------------------------------ */
/* Trace helpers                                                       */
/* ------------------------------------------------------------------ */

/** Strip info for insert/delete frames: the prefix's own address, `len` bits that count. */
const prefixProbe = (p, bit, read) => ({ addr: p.addr, bit, read, best: null, len: p.len, kind: 'prefix' });
const pathEdges = (path) => path.slice(1).map((k, i) => [path[i], k]);

function snap(trie, { nodes = {}, path = [], edges = pathEdges(path), best = null, probe, scan, message }) {
  const f = {
    trie,
    highlight: Object.freeze({
      nodes: Object.freeze({ ...nodes }),
      edges: Object.freeze(edges.map((e) => Object.freeze([...e]))),
      path: Object.freeze([...path]),
      best,
    }),
    message,
  };
  if (probe) f.probe = Object.freeze({ ...probe });
  if (scan) f.scan = Object.freeze({ ...scan });
  return Object.freeze(f);
}

const freezeResult = (result, trace) => Object.freeze({ result: Object.freeze(result), trace: Object.freeze(trace) });
const plural = (n, word, pl = `${word}s`) => `${n} ${n === 1 ? word : pl}`;
const dirWord = (b) => (b ? 'right (1)' : 'left (0)');
const describeNode = (n) => (n.route ? `node ${nodeName(n)}` : `node ${nodeName(n)} (no route)`);

/* ------------------------------------------------------------------ */
/* Lookup: binary trie walk                                            */
/* ------------------------------------------------------------------ */

/**
 * Walk one bit per level from the root, remembering the last route seen; stop when the
 * child for the next bit is missing (or after 32 bits).
 * result: { route, nextHop, visits (nodes touched, root included), bitsRead, path }
 */
export function lookup(trie, addr) {
  assertAddress(addr);
  const A = formatIPv4(addr);
  const trace = [];
  let node = trie;
  let best = node.route || null;
  const path = [node.key];
  const bestKey = () => (best ? routeKey(best) : null);
  const bestNode = () => (best ? keyOfBits(prefixBits(best.prefix)) : null);
  const roles = (cur, curRole = 'current') => {
    const r = {};
    const b = bestNode();
    if (b) r[b] = 'best';
    r[cur] = curRole;
    return r;
  };
  const probe = (bit, read) => ({ addr, bit, read, best });

  trace.push(snap(trie, {
    nodes: roles(node.key), path, best: bestKey(), probe: probe(null, 0),
    message: `Look up ${A}. Start at the root, the empty prefix 0.0.0.0/0. ${node.route
      ? `The root holds the default route → best = ${node.route.nextHop}.`
      : 'The root holds no route (there is no default route), so best = none for now.'}`,
  }));

  let i = 0;
  let stoppedAt = null;
  while (i < W) {
    const b = bitAt(addr, i);
    const child = childOf(node, b);
    if (!child) { stoppedAt = i; break; }
    node = child;
    path.push(node.key);
    i++;
    let tail;
    if (node.route) {
      best = node.route;
      tail = `${describeNode(node)} holds a route → best = ${node.route.nextHop}.`;
    } else {
      tail = `${describeNode(node)}; best stays ${best ? `${best.nextHop} (${routeKey(best)})` : 'none'}.`;
    }
    trace.push(snap(trie, {
      nodes: roles(node.key), path, best: bestKey(), probe: probe(i - 1, i),
      message: `Bit ${i} of ${A} is ${b} → go ${dirWord(b)}; ${tail}`,
    }));
  }

  if (stoppedAt !== null) {
    const b = bitAt(addr, stoppedAt);
    trace.push(snap(trie, {
      nodes: roles(node.key, 'missing'), path, best: bestKey(), probe: probe(stoppedAt, stoppedAt),
      message: `Bit ${stoppedAt + 1} of ${A} is ${b}, but ${nodeName(node)} has no ${b}-child → stop. No longer prefix can match below here.`,
    }));
  }

  const visits = path.length;
  const bitsRead = path.length - 1;
  const endNodes = {};
  for (const k of path) endNodes[k] = 'visited';
  const bn = bestNode();
  if (bn) endNodes[bn] = 'found';
  const bestPath = bn ? path.slice(0, path.indexOf(bn) + 1) : [];
  trace.push(snap(trie, {
    nodes: endNodes, path: bestPath.length ? bestPath : path, best: bestKey(), probe: { addr, bit: null, read: bitsRead, best, done: true },
    message: best
      ? `Done after ${plural(visits, 'node visit')} (${plural(bitsRead, 'bit')} read). Longest match: ${formatRoute(best)} (${plural(best.prefix.len, 'bit')} match). Forward ${A} to ${best.nextHop}.`
      : `Done after ${plural(visits, 'node visit')}: no route matches ${A} and there is no default route, so the packet is dropped.`,
  }));

  return freezeResult({ route: best, nextHop: best ? best.nextHop : null, visits, bitsRead, path: Object.freeze([...path]) }, trace);
}

/* ------------------------------------------------------------------ */
/* Lookup: linear scan (for comparison)                                */
/* ------------------------------------------------------------------ */

/**
 * Check every route in table order, keeping the longest match so far.
 * result: { route, nextHop, comparisons, firstMatch } — firstMatch is what a (wrong)
 * "stop at the first match" router would pick.
 */
export function linearLookup(routes, addr, { trie = fromTable(routes) } = {}) {
  assertAddress(addr);
  const A = formatIPv4(addr);
  const trace = [];
  const n = routes.length;
  let best = null;
  let firstMatch = null;
  const nodeFor = (r) => keyOfBits(prefixBits(r.prefix));
  const roles = () => (best ? { [nodeFor(best)]: 'best' } : {});
  trace.push(snap(trie, {
    nodes: {}, best: null, probe: { addr, bit: null, read: 0, best: null },
    message: n
      ? `Linear scan for ${A}: compare it with all ${plural(n, 'route')} in table order and keep the longest match.`
      : `Linear scan for ${A}: the table is empty, so nothing can match.`,
  }));
  routes.forEach((r, i) => {
    const d = firstDifference(r.prefix, addr);
    const m = d < 0;
    let tail;
    if (!m) tail = `bit ${d + 1} differs → no match.`;
    else if (!best || r.prefix.len > best.prefix.len) {
      tail = `${r.prefix.len === 0 ? 'a /0 matches everything' : `the first ${plural(r.prefix.len, 'bit')} match`}${best ? `, and /${r.prefix.len} is longer than /${best.prefix.len}` : ''} → best = ${r.nextHop}.`;
      best = r;
    } else tail = `it matches, but /${r.prefix.len} is shorter than the best so far (/${best.prefix.len}) → keep ${best.nextHop}.`;
    if (m && !firstMatch) firstMatch = r;
    trace.push(snap(trie, {
      nodes: roles(), best: best ? routeKey(best) : null,
      probe: { addr, bit: m ? null : d, read: 0, best, compare: r },
      scan: { index: i, matched: m },
      message: `Route ${i + 1}/${n}: ${formatRoute(r)}. ${tail.charAt(0).toUpperCase()}${tail.slice(1)}`,
    }));
  });
  const wrongFirst = firstMatch && best && firstMatch !== best;
  trace.push(snap(trie, {
    nodes: best ? { [nodeFor(best)]: 'found' } : {}, best: best ? routeKey(best) : null,
    probe: { addr, bit: null, read: 0, best, done: true },
    message: `${best ? `Scanned all ${plural(n, 'route')} (${plural(n, 'comparison')}). Longest match: ${formatRoute(best)}. Forward ${A} to ${best.nextHop}.` : `Scanned all ${plural(n, 'route')}: none matches ${A}, so the packet is dropped.`}${wrongFirst ? ` A router that stopped at the first match (${formatRoute(firstMatch)}) would have sent it the wrong way.` : ''}`,
  }));
  return freezeResult({ route: best, nextHop: best ? best.nextHop : null, comparisons: n, firstMatch }, trace);
}

/* ------------------------------------------------------------------ */
/* Insert and delete with traces                                       */
/* ------------------------------------------------------------------ */

/** Walk down an existing path for `bits`, one frame per bit. Returns { node, path, i } where i = bits walked. */
function walkExisting(trie, bits, trace, verb, prefix) {
  let node = trie;
  const path = [node.key];
  let i = 0;
  while (i < bits.length) {
    const b = bits[i];
    const child = childOf(node, b);
    if (!child) break;
    node = child;
    path.push(node.key);
    i++;
    trace.push(snap(trie, {
      nodes: { [node.key]: 'current' }, path, probe: prefixProbe(prefix, i - 1, i),
      message: `${verb}: bit ${i} of the prefix is ${b} → go ${dirWord(Number(b))} to ${describeNode(node)}.`,
    }));
  }
  return { node, path, i };
}

/** result: { trie, inserted (new prefix), replaced (old next hop or null), created (new nodes) } */
export function insert(trie, prefix, nextHop) {
  const route = makeRoute(prefix, nextHop);
  const P = formatPrefix(route.prefix);
  const bits = prefixBits(route.prefix);
  const verb = `Insert ${P} → ${route.nextHop}`;
  const PFX = route.prefix;
  const trace = [];
  trace.push(snap(trie, {
    nodes: { [trie.key]: 'current' }, path: [trie.key], probe: prefixProbe(PFX, null, 0),
    message: `${verb}: ${bits.length === 0
      ? 'a /0 prefix has no bits, so its route lives at the root.'
      : `walk down its first ${plural(bits.length, 'bit')} (${groupBits(bits)}), creating nodes that are missing.`}`,
  }));
  const { node, path, i } = walkExisting(trie, bits, trace, verb, PFX);

  if (i < bits.length) {
    const next = insertSilent(trie, route);
    const created = bits.length - i;
    const newKeys = {};
    for (let j = i + 1; j <= bits.length; j++) newKeys[keyOfBits(bits.slice(0, j))] = 'new';
    const fullPath = [...path, ...Object.keys(newKeys)];
    trace.push(snap(next, {
      nodes: newKeys, path: fullPath, probe: prefixProbe(PFX, bits.length - 1, bits.length),
      message: `${verb}: ${nodeName(node)} has no ${bits[i]}-child, so create ${plural(created, 'new node')} for bit${created === 1 ? '' : 's'} ${i + 1}${created > 1 ? `–${bits.length}` : ''} (${groupBits(bits.slice(i))}) and store the route at the last one.`,
    }));
    return freezeResult({ trie: next, inserted: true, replaced: null, created }, trace);
  }

  if (node.route && node.route.nextHop === route.nextHop) {
    trace.push(snap(trie, { nodes: { [node.key]: 'found' }, path, probe: prefixProbe(PFX, null, bits.length), message: `${verb}: this exact route is already in the table. Nothing changes.` }));
    return freezeResult({ trie, inserted: false, replaced: null, created: 0 }, trace);
  }
  const next = insertSilent(trie, route);
  if (node.route) {
    trace.push(snap(next, {
      nodes: { [node.key]: 'new' }, path, probe: prefixProbe(PFX, null, bits.length),
      message: `${verb}: ${P} already had a route via ${node.route.nextHop}. One route per prefix: the next hop is replaced, ${node.route.nextHop} → ${route.nextHop}.`,
    }));
    return freezeResult({ trie: next, inserted: false, replaced: node.route.nextHop, created: 0 }, trace);
  }
  trace.push(snap(next, {
    nodes: { [node.key]: 'new' }, path, probe: prefixProbe(PFX, null, bits.length),
    message: `${verb}: node ${P} already exists as an empty branch node, so no new nodes are needed: store the route there.`,
  }));
  return freezeResult({ trie: next, inserted: true, replaced: null, created: 0 }, trace);
}

/** result: { trie, removed (boolean), route (the removed one or null), pruned (number of nodes deleted) } */
export function remove(trie, prefix) {
  const p = makePrefix(prefix.addr, prefix.len);
  const P = formatPrefix(p);
  const bits = prefixBits(p);
  const verb = `Delete ${P}`;
  const PFX = p;
  const trace = [];
  trace.push(snap(trie, {
    nodes: { [trie.key]: 'current' }, path: [trie.key], probe: prefixProbe(PFX, null, 0),
    message: `${verb}: ${bits.length ? `follow its ${plural(bits.length, 'bit')} (${groupBits(bits)}) down from the root.` : 'a /0 route lives at the root.'}`,
  }));
  const { node, path, i } = walkExisting(trie, bits, trace, verb, PFX);
  if (i < bits.length) {
    trace.push(snap(trie, { nodes: { [node.key]: 'missing' }, path, probe: prefixProbe(PFX, i, i), message: `${verb}: ${nodeName(node)} has no ${bits[i]}-child, so ${P} is not in the table. Nothing changes.` }));
    return freezeResult({ trie, removed: false, route: null, pruned: 0 }, trace);
  }
  if (!node.route) {
    trace.push(snap(trie, { nodes: { [node.key]: 'missing' }, path, probe: prefixProbe(PFX, null, bits.length), message: `${verb}: node ${P} exists but holds no route (it is only a branch point), so there is nothing to delete.` }));
    return freezeResult({ trie, removed: false, route: null, pruned: 0 }, trace);
  }
  const old = node.route;
  trace.push(snap(trie, { nodes: { [node.key]: 'delete' }, path, probe: prefixProbe(PFX, null, bits.length), message: `${verb}: found ${formatRoute(old)}. Remove its route from the node.` }));

  const next = removeSilent(trie, p);
  const gone = path.filter((k) => !findNode(next, k.slice(1)));
  if (!gone.length) {
    trace.push(snap(next, {
      nodes: { [node.key]: 'current' }, path, probe: prefixProbe(PFX, null, bits.length),
      message: `${verb}: done. ${node.bits === '' ? 'The root always stays' : `Node ${P} stays as an empty branch node because it still has children below it`}; no nodes are pruned.`,
    }));
    return freezeResult({ trie: next, removed: true, route: old, pruned: 0 }, trace);
  }
  // Intermediate state: route cleared, nothing pruned yet (this one frame may have empty leaves).
  const cleared = setAt(trie, bits, 0, withRoute(null));
  const survivor = path[path.length - gone.length - 1];
  const survNode = findNode(next, survivor.slice(1));
  const doomed = {};
  for (const k of gone) doomed[k] = 'delete';
  const why = survNode.bits === '' && !survNode.route && !survNode.zero && !survNode.one ? 'it is the root'
    : survNode.route ? 'it holds a route' : 'it still has another child';
  trace.push(snap(cleared, {
    nodes: doomed, path, probe: prefixProbe(PFX, null, bits.length),
    message: `${verb}: that node now has no route and no children, so it is useless. Prune it and every empty ancestor with no other child: ${plural(gone.length, 'node')}, up to ${nodeName(survNode)}.`,
  }));
  trace.push(snap(next, {
    nodes: { [survivor]: 'current' }, path: path.slice(0, path.length - gone.length), probe: prefixProbe(PFX, null, bits.length),
    message: `${verb}: done. ${plural(gone.length, 'node')} pruned; ${nodeName(survNode)} stays because ${why}.`,
  }));
  return freezeResult({ trie: next, removed: true, route: old, pruned: gone.length }, trace);
}

/* ------------------------------------------------------------------ */
/* Display helpers (pure): compressed drawing + highlight projection   */
/* ------------------------------------------------------------------ */

/**
 * A drawing tree for the renderer: { key, bits, route, edgeBits, left, right }.
 * compress: false → every trie node (one bit per edge).
 * compress: true  → chains of empty one-child nodes are drawn as a single edge whose
 *                   edgeBits hold all the bits on it (like a path-compressed trie; the
 *                   trie in memory is unchanged).
 */
export function displayTree(trie, { compress = false } = {}) {
  const build = (node, edgeBits) => {
    const kid = (b) => {
      let c = childOf(node, b);
      if (!c) return null;
      let acc = b;
      while (compress && !c.route && (c.zero ? 1 : 0) + (c.one ? 1 : 0) === 1) {
        const nb = c.zero ? '0' : '1';
        acc += nb;
        c = childOf(c, nb);
      }
      return build(c, acc);
    };
    return Object.freeze({ key: node.key, bits: node.bits, route: node.route, edgeBits, left: kid('0'), right: kid('1') });
  };
  return build(trie, '');
}

/**
 * Map a trace highlight (in trie keys) onto a display tree. Hidden nodes (inside a
 * compressed edge) move their 'current' / 'missing' role onto that edge:
 * → { nodes, edges, path, best, edgeRoles: {[childKey]: 'active'|'stopped'}, edgeProgress: {[childKey]: {read, total}} }
 */
export function projectHighlight(display, hl) {
  const shown = new Map();
  const parent = new Map();
  const walk = (d, p) => { shown.set(d.key, d); if (p) parent.set(d.key, p); if (d.left) walk(d.left, d); if (d.right) walk(d.right, d); };
  walk(display, null);
  const below = (bits) => { // the first shown node at or below this bit path
    let d = display;
    while (d.bits.length < bits.length) {
      const c = bits[d.bits.length] === '0' ? d.left : d.right;
      if (!c) return null;
      if (c.bits.length >= bits.length) return c.bits.startsWith(bits) ? c : null;
      if (!bits.startsWith(c.bits)) return null;
      d = c;
    }
    return d.bits === bits ? d : null;
  };
  const nodes = {};
  const edgeRoles = {};
  const edgeProgress = {};
  for (const [k, role] of Object.entries(hl.nodes || {})) {
    if (shown.has(k)) { nodes[k] = role; continue; }
    if (role !== 'current' && role !== 'missing' && role !== 'new' && role !== 'delete') continue;
    const d = below(k.slice(1));
    if (!d) continue;
    const p = parent.get(d.key);
    if (role === 'new' || role === 'delete') { edgeRoles[d.key] = role; continue; }
    edgeRoles[d.key] = role === 'current' ? 'active' : 'stopped';
    edgeProgress[d.key] = Object.freeze({ read: k.length - 1 - p.bits.length, total: d.edgeBits.length });
  }
  const path = (hl.path || []).filter((k) => shown.has(k));
  const edges = pathEdges(path);
  const last = (hl.path || [])[(hl.path || []).length - 1];
  if (last && !shown.has(last)) {
    const d = below(last.slice(1));
    if (d && path.length) edges.push([path[path.length - 1], d.key]);
  }
  return Object.freeze({ nodes, edges, path, best: hl.best ?? null, edgeRoles, edgeProgress });
}

/* ------------------------------------------------------------------ */
/* Presets (also used by the page's worked example and the tests)      */
/* ------------------------------------------------------------------ */

export const PRESETS = Object.freeze({
  isp: Object.freeze({
    label: 'Small ISP: overlapping routes + default',
    table: ['0.0.0.0/0 eth0', '10.0.0.0/8 eth2', '198.51.100.0/24 eth1', '203.0.113.0/24 eth1', '203.0.113.128/25 eth2', '203.0.113.200/32 eth3'].join('\n'),
    address: '203.0.113.200',
    samples: ['203.0.113.200', '203.0.113.150', '203.0.113.9', '192.0.2.1'],
  }),
  home: Object.freeze({
    label: 'Home router',
    table: ['0.0.0.0/0 wan', '192.168.1.0/24 lan', '192.168.1.1/32 local', '10.8.0.0/24 vpn'].join('\n'),
    address: '192.168.1.37',
    samples: ['192.168.1.37', '192.168.1.1', '10.8.0.5', '198.51.100.7'],
  }),
  edges: Object.freeze({
    label: 'Edge cases: /0, /1 and /32',
    table: ['0.0.0.0/0 eth0', '128.0.0.0/1 eth1', '192.0.2.0/24 eth2', '192.0.2.1/32 eth3', '255.255.255.255/32 eth2'].join('\n'),
    address: '192.0.2.1',
    samples: ['192.0.2.1', '192.0.2.2', '100.64.0.1', '255.255.255.255'],
  }),
  private: Object.freeze({
    label: 'Private ranges, no default route',
    table: ['10.0.0.0/8 eth1', '10.1.0.0/16 eth2', '172.16.0.0/12 eth3', '192.168.0.0/16 eth0'].join('\n'),
    address: '10.1.7.42',
    samples: ['10.1.7.42', '10.200.0.1', '172.31.255.254', '203.0.113.9'],
  }),
});
