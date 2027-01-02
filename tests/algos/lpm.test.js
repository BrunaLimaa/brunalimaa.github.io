import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as lpm from '../../cs/algos/lpm.js';
import { mulberry32, randInt, shuffle } from '../helpers/prng.js';

const ROLES = new Set(['current', 'best', 'found', 'missing', 'new', 'delete', 'visited']);
const P = (s) => lpm.parsePrefix(s);
const A = (s) => lpm.parseIPv4(s);
const R = (p, hop) => Object.freeze({ prefix: P(p), nextHop: hop });
const rand32 = (rng) => (randInt(rng, 0, 0xffff) * 0x10000 + randInt(rng, 0, 0xffff)) >>> 0;

/** A random route table: mixes short, octet-aligned and long prefixes, often nested. */
function randomTable(rng, n) {
  let routes = Object.freeze([]);
  const bases = [rand32(rng), rand32(rng), rand32(rng)];
  for (let i = 0; i < n; i++) {
    const len = rng() < 0.15 ? randInt(rng, 0, 4) : rng() < 0.5 ? [8, 16, 24, 32][randInt(rng, 0, 3)] : randInt(rng, 0, 32);
    const base = rng() < 0.7 ? bases[randInt(rng, 0, 2)] ^ (rng() < 0.5 ? 0 : rand32(rng) >>> randInt(rng, 8, 31)) : rand32(rng);
    const addr = (base & lpm.maskOf(len)) >>> 0;
    routes = lpm.tableInsert(routes, Object.freeze({ prefix: lpm.makePrefix(addr, len), nextHop: `h${randInt(rng, 0, 5)}` }));
  }
  return routes;
}

/** Addresses worth testing against a table: random ones plus ones inside / at the edges of each prefix. */
function probes(rng, routes, k = 20) {
  const out = [0, 0xffffffff];
  for (let i = 0; i < k; i++) out.push(rand32(rng));
  for (const r of routes) {
    out.push(r.prefix.addr, lpm.lastAddress(r.prefix), (r.prefix.addr | (rand32(rng) & ~lpm.maskOf(r.prefix.len))) >>> 0);
    if (r.prefix.len > 0) out.push((r.prefix.addr ^ (1 << (32 - r.prefix.len))) >>> 0); // flip the last prefix bit
  }
  return out;
}

const keysOf = (t, out = new Map()) => { if (t) { out.set(t.key, t); keysOf(t.zero, out); keysOf(t.one, out); } return out; };

/** Every frame frozen and well-formed; highlights point at real nodes; the last frame's trie is `finalTrie`. */
function checkTrace(trace, finalTrie) {
  assert.ok(Array.isArray(trace) && trace.length > 0 && Object.isFrozen(trace), 'trace is a non-empty frozen array');
  for (const [i, f] of trace.entries()) {
    assert.ok(Object.isFrozen(f) && Object.isFrozen(f.highlight) && Object.isFrozen(f.highlight.nodes), `frame ${i} frozen`);
    assert.ok(lpm.isValidTrie(f.trie, { allowEmptyLeaves: true }), `frame ${i}: valid trie`);
    assert.equal(typeof f.message, 'string');
    assert.ok(f.message.length > 15, `frame ${i}: real message`);
    const nodes = keysOf(f.trie);
    for (const [k, role] of Object.entries(f.highlight.nodes)) {
      assert.ok(ROLES.has(role), `known role ${role}`);
      assert.ok(nodes.has(k), `frame ${i}: highlighted ${k} exists`);
    }
    const path = f.highlight.path;
    if (path.length) assert.equal(path[0], 'n', `frame ${i}: path starts at the root`);
    for (let j = 1; j < path.length; j++) {
      assert.ok(nodes.has(path[j]), `frame ${i}: path node exists`);
      assert.equal(path[j].length, path[j - 1].length + 1, 'path goes down one level at a time');
      assert.ok(path[j].startsWith(path[j - 1]), 'path follows parent → child');
    }
    for (const [a, b] of f.highlight.edges) {
      const pa = nodes.get(a);
      assert.ok(pa && (pa.zero?.key === b || pa.one?.key === b), `frame ${i}: edge ${a}→${b} exists`);
    }
    if (f.highlight.best !== null) {
      const p = P(f.highlight.best);
      const n = lpm.findNode(f.trie, lpm.prefixBits(p));
      assert.ok(n && n.route && lpm.prefixEquals(n.route.prefix, p), `frame ${i}: best route is in the trie`);
    }
    if (f.probe) {
      assert.ok(lpm.isAddress(f.probe.addr));
      assert.ok(f.probe.bit === null || (f.probe.bit >= 0 && f.probe.bit < 32), 'probe bit in range');
      assert.ok(f.probe.read >= 0 && f.probe.read <= 32, 'probe read in range');
    }
  }
  assert.ok(lpm.equals(trace[trace.length - 1].trie, finalTrie), 'last frame equals the result');
}

describe('parsing and formatting', () => {
  test('addresses round-trip', () => {
    for (const s of ['0.0.0.0', '255.255.255.255', '192.0.2.1', '10.1.7.42', '203.0.113.150', '128.0.0.0', '1.2.3.4']) {
      assert.equal(lpm.formatIPv4(A(s)), s);
    }
    assert.equal(A('203.0.113.150'), 3405803926, 'the value quoted on the page');
    assert.equal(A('10.1.7.42'), 167839530, 'the value quoted on the page');
    assert.equal(A('255.255.255.255'), 0xffffffff);
    assert.equal(A(' 192.0.2.1 '), A('192.0.2.1'), 'surrounding spaces are trimmed');
    const rng = mulberry32(11);
    for (let i = 0; i < 2000; i++) { const n = rand32(rng); assert.equal(A(lpm.formatIPv4(n)), n); }
  });

  test('bad addresses are rejected with LpmError', () => {
    for (const s of ['', '1.2.3', '1.2.3.4.5', '256.0.0.1', '1.2.3.-4', '1..3.4', '01.2.3.4', '1.2.3.004', '1.2.3.4 5', 'a.b.c.d', '0x1.2.3.4', '1.2.3.4/8', '1e2.0.0.1', '+1.2.3.4']) {
      assert.throws(() => A(s), lpm.LpmError, `rejects "${s}"`);
    }
    assert.throws(() => A(null), lpm.LpmError);
    assert.throws(() => A(42), lpm.LpmError);
    assert.match((() => { try { A('010.0.0.1'); } catch (e) { return e.message; } })(), /leading zero.*octal/);
    assert.throws(() => lpm.formatIPv4(-1), TypeError);
    assert.throws(() => lpm.formatIPv4(2 ** 32), TypeError);
    assert.throws(() => lpm.formatIPv4(1.5), TypeError);
  });

  test('prefixes round-trip, including /0 and /32', () => {
    for (const s of ['0.0.0.0/0', '10.0.0.0/8', '172.16.0.0/12', '203.0.113.128/25', '192.0.2.1/32', '255.255.255.255/32', '128.0.0.0/1']) {
      assert.equal(lpm.formatPrefix(P(s)), s);
    }
    assert.ok(Object.isFrozen(P('10.0.0.0/8')));
  });

  test('bad prefixes are rejected', () => {
    for (const s of ['10.0.0.0', '10.0.0.0/', '10.0.0.0/33', '10.0.0.0/-1', '10.0.0.0/08', '10.0.0.0/8/8', '10.0.0.0/a', '/8', '10.0.0/8', '10.0.0.0/ 8']) {
      assert.throws(() => P(s), lpm.LpmError, `rejects "${s}"`);
    }
    const bare = (() => { try { P('192.0.2.7'); } catch (e) { return e; } })();
    assert.equal(bare.suggestion, '192.0.2.7/32', 'a bare address suggests /32');
  });

  test('canonicalisation policy: strict rejects host bits (with a suggestion), non-strict clears them', () => {
    const err = (() => { try { P('10.1.2.3/16'); } catch (e) { return e; } })();
    assert.ok(err instanceof lpm.LpmError);
    assert.equal(err.suggestion, '10.1.0.0/16');
    assert.equal(lpm.formatPrefix(lpm.parsePrefix('10.1.2.3/16', { strict: false })), '10.1.0.0/16');
    assert.equal(lpm.formatPrefix(lpm.parsePrefix('203.0.113.200/25', { strict: false })), '203.0.113.128/25');
    assert.equal(lpm.formatPrefix(lpm.parsePrefix('1.2.3.4/0', { strict: false })), '0.0.0.0/0');
    assert.throws(() => P('1.2.3.4/0'), lpm.LpmError, 'a /0 with any bit set is not canonical');
    assert.throws(() => lpm.makePrefix(A('10.1.2.3'), 16), lpm.LpmError);
    assert.ok(lpm.isCanonical(A('10.1.0.0'), 16) && !lpm.isCanonical(A('10.1.0.1'), 16));
    const rng = mulberry32(5);
    for (let i = 0; i < 500; i++) {
      const addr = rand32(rng), len = randInt(rng, 0, 32);
      const p = lpm.parsePrefix(`${lpm.formatIPv4(addr)}/${len}`, { strict: false });
      assert.ok(lpm.isCanonical(p.addr, p.len));
      assert.ok(lpm.matches(p, addr), 'the canonical prefix still contains the written address');
    }
  });

  test('next hops', () => {
    for (const s of ['eth0', 'wan', '198.51.100.1', 'ge-0-0-0', 'a:b', 'x_y.z']) assert.equal(lpm.parseNextHop(s), s);
    for (const s of ['', ' ', 'eth 0', 'a@b', 'x'.repeat(17), 'é']) assert.throws(() => lpm.parseNextHop(s), lpm.LpmError);
  });
});

describe('masks and matching', () => {
  test('maskOf for every length, with the /0 and /32 edge cases', () => {
    assert.equal(lpm.maskOf(0), 0, '/0: no bits (a naive shift by 32 would give all ones)');
    assert.equal(lpm.maskOf(32), 0xffffffff);
    assert.equal(lpm.maskOf(1), 0x80000000, 'unsigned, not negative');
    for (let len = 0; len <= 32; len++) {
      const m = lpm.maskOf(len);
      assert.ok(m >= 0, 'unsigned');
      assert.equal(lpm.toBits(m), '1'.repeat(len) + '0'.repeat(32 - len), `mask /${len}`);
    }
    assert.equal(lpm.netmask(24), '255.255.255.0');
    assert.equal(lpm.netmask(25), '255.255.255.128');
    assert.equal(lpm.netmask(12), '255.240.0.0');
    for (const bad of [-1, 33, 1.5, NaN]) assert.throws(() => lpm.maskOf(bad), TypeError);
  });

  test('matches, sizes and first differences', () => {
    assert.ok(lpm.matches(P('0.0.0.0/0'), 0) && lpm.matches(P('0.0.0.0/0'), 0xffffffff), '/0 matches everything');
    assert.ok(lpm.matches(P('192.0.2.1/32'), A('192.0.2.1')));
    assert.ok(!lpm.matches(P('192.0.2.1/32'), A('192.0.2.0')) && !lpm.matches(P('192.0.2.1/32'), A('192.0.2.2')), '/32 matches one address');
    assert.ok(lpm.matches(P('203.0.113.128/25'), A('203.0.113.150')) && !lpm.matches(P('203.0.113.128/25'), A('203.0.113.9')), 'the page example');
    assert.ok(!lpm.matches(P('10.1.1.0/24'), A('10.1.10.5')), 'the text-prefix trap from the page');
    assert.equal(lpm.prefixSize(P('0.0.0.0/0')), 2 ** 32);
    assert.equal(lpm.prefixSize(P('203.0.113.128/25')), 128);
    assert.equal(lpm.lastAddress(P('203.0.113.0/24')), A('203.0.113.255'));
    assert.equal(lpm.lastAddress(P('0.0.0.0/0')), 0xffffffff);
    assert.equal(lpm.firstDifference(P('203.0.113.128/25'), A('203.0.113.9')), 24);
    assert.equal(lpm.firstDifference(P('203.0.113.128/25'), A('203.0.113.150')), -1);
    const rng = mulberry32(99);
    for (let i = 0; i < 3000; i++) {
      const addr = rand32(rng), len = randInt(rng, 0, 32);
      const p = lpm.makePrefix((rand32(rng) & lpm.maskOf(len)) >>> 0, len);
      const viaBits = lpm.toBits(addr, len) === lpm.prefixBits(p);
      assert.equal(lpm.matches(p, addr), viaBits, 'mask test agrees with comparing bit strings');
      assert.equal(lpm.firstDifference(p, addr) === -1, viaBits);
      const d = lpm.firstDifference(p, addr);
      if (d >= 0) assert.ok(lpm.bitAt(addr, d) !== lpm.bitAt(p.addr, d) && lpm.toBits(addr, d) === lpm.toBits(p.addr, d));
    }
  });

  test('bit helpers', () => {
    assert.equal(lpm.bitAt(A('128.0.0.0'), 0), 1);
    assert.equal(lpm.bitAt(A('0.0.0.1'), 31), 1);
    assert.equal(lpm.bitAt(A('0.0.0.1'), 30), 0);
    assert.equal(lpm.groupBits(lpm.toBits(A('10.1.7.42'))), '00001010 00000001 00000111 00101010');
    assert.equal(lpm.bitsToAddress(''), 0);
    assert.equal(lpm.bitsToAddress('1'), 0x80000000);
  });
});

describe('text tables', () => {
  test('parse and format round-trip, comments, "via", duplicates and errors', () => {
    const { routes, errors } = lpm.parseTable('# core\n0.0.0.0/0 eth0\n\n10.0.0.0/8 via eth2\n10.0.0.0/8 -> eth3  # replaces\n10.1.2.3/16 eth1\nbogus\n192.0.2.0/24 bad hop');
    assert.deepEqual(routes.map(lpm.formatRoute), ['0.0.0.0/0 → eth0', '10.0.0.0/8 → eth3']);
    assert.deepEqual(errors.map((e) => e.line), [6, 7, 8]);
    assert.equal(errors[0].suggestion, '10.1.0.0/16');
    const again = lpm.parseTable(lpm.formatTable(routes));
    assert.equal(lpm.formatTable(again.routes), lpm.formatTable(routes));
    assert.equal(again.errors.length, 0);
    const capped = lpm.parseTable('1.0.0.0/8 a\n2.0.0.0/8 b\n3.0.0.0/8 c\n1.0.0.0/8 d', { max: 2 });
    assert.equal(capped.routes.length, 2);
    assert.equal(capped.errors.length, 1, 'over the cap is an error, but replacing an existing prefix is not');
    assert.equal(capped.routes[0].nextHop, 'd');
  });

  test('every preset parses cleanly and its samples are valid', () => {
    for (const [id, p] of Object.entries(lpm.PRESETS)) {
      const { routes, errors } = lpm.parseTable(p.table);
      assert.equal(errors.length, 0, `${id} parses`);
      assert.ok(routes.length >= 3 && routes.length <= 24);
      for (const s of [p.address, ...p.samples]) A(s);
    }
  });
});

describe('trie lookup', () => {
  const isp = lpm.parseTable(lpm.PRESETS.isp.table).routes;
  const ispTrie = lpm.fromTable(isp);

  test('the worked example on the page', () => {
    const expect = { '203.0.113.200': 'eth3', '203.0.113.150': 'eth2', '203.0.113.9': 'eth1', '192.0.2.1': 'eth0' };
    for (const [a, hop] of Object.entries(expect)) {
      const { result, trace } = lpm.lookup(ispTrie, A(a));
      assert.equal(result.nextHop, hop, a);
      checkTrace(trace, ispTrie);
      assert.equal(lpm.linearLookup(isp, A(a)).result.nextHop, hop);
    }
    const r = lpm.lookup(ispTrie, A('203.0.113.150')).result;
    assert.equal(r.visits, 26, 'page: 26 node visits');
    assert.equal(r.bitsRead, 25, 'page: 25 bits read');
    assert.equal(lpm.linearLookup(isp, A('203.0.113.150')).result.comparisons, 6, 'page: 6 comparisons');
    assert.equal(lpm.countNodes(ispTrie), 61, 'page: the six ISP routes need 61 nodes');
    assert.equal(lpm.lookup(ispTrie, A('203.0.113.200')).result.visits, 33, 'a /32 hit reads all 32 bits');
  });

  test('messages quote the actual bit and decision', () => {
    const { trace } = lpm.lookup(ispTrie, A('203.0.113.150'));
    assert.match(trace[0].message, /default route → best = eth0/);
    assert.equal(trace[25].message, 'Bit 25 of 203.0.113.150 is 1 → go right (1); node 203.0.113.128/25 holds a route → best = eth2.');
    assert.match(trace[26].message, /Bit 26 of 203\.0\.113\.150 is 0, but 203\.0\.113\.128\/25 has no 0-child → stop/);
    assert.match(trace[trace.length - 1].message, /Longest match: 203\.0\.113\.128\/25 → eth2/);
  });

  test('no match without a default route; empty table', () => {
    const priv = lpm.fromTable(lpm.parseTable(lpm.PRESETS.private.table).routes);
    const { result, trace } = lpm.lookup(priv, A('203.0.113.9'));
    assert.equal(result.route, null);
    assert.match(trace[trace.length - 1].message, /dropped/);
    checkTrace(trace, priv);
    const e = lpm.lookup(lpm.emptyTrie(), A('1.2.3.4'));
    assert.equal(e.result.route, null);
    assert.equal(e.result.visits, 1);
    checkTrace(e.trace, lpm.emptyTrie());
    assert.equal(lpm.linearLookup([], A('1.2.3.4')).result.route, null);
  });

  test('edge-case preset: /0, /1 and /32', () => {
    const t = lpm.fromTable(lpm.parseTable(lpm.PRESETS.edges.table).routes);
    const hop = (a) => lpm.lookup(t, A(a)).result.nextHop;
    assert.equal(hop('192.0.2.1'), 'eth3');
    assert.equal(hop('192.0.2.2'), 'eth2');
    assert.equal(hop('100.64.0.1'), 'eth0');
    assert.equal(hop('128.0.0.0'), 'eth1');
    assert.equal(hop('255.255.255.255'), 'eth2');
    assert.equal(hop('255.255.255.254'), 'eth1');
  });

  test('random tables: trie lookup = linear scan = brute-force longest match; traces valid', () => {
    const rng = mulberry32(20270102);
    for (let round = 0; round < 250; round++) {
      const routes = randomTable(rng, randInt(rng, 0, 24));
      const trie = lpm.fromTable(routes);
      assert.ok(lpm.isValidTrie(trie));
      assert.equal(lpm.routesOf(trie).length, routes.length);
      for (const addr of probes(rng, routes, 8)) {
        const want = lpm.longestMatch(routes, addr);
        const walk = lpm.lookup(trie, addr);
        const scan = lpm.linearLookup(routes, addr, { trie });
        assert.equal(walk.result.route === null ? null : lpm.routeKey(walk.result.route), want === null ? null : lpm.routeKey(want));
        assert.equal(scan.result.route, want, 'linear scan returns the same route object');
        if (want) assert.equal(walk.result.nextHop, want.nextHop);
        assert.ok(walk.result.visits >= 1 && walk.result.visits <= 33);
        assert.equal(scan.result.comparisons, routes.length);
        if (round % 10 === 0) {
          checkTrace(walk.trace, trie);
          checkTrace(scan.trace, trie);
          const last = walk.trace[walk.trace.length - 1];
          assert.equal(last.highlight.best, want ? lpm.routeKey(want) : null, 'last frame shows the result');
          assert.equal(scan.trace.length, routes.length + 2, 'one frame per route, plus start and end');
        }
        const fm = routes.find((r) => lpm.matches(r.prefix, addr)) || null;
        assert.equal(scan.result.firstMatch, fm);
      }
    }
  });
});

describe('insert and delete', () => {
  test('insert builds the same trie as fromTable; duplicate prefix replaces the next hop', () => {
    let t = lpm.emptyTrie();
    const r1 = lpm.insert(t, P('10.0.0.0/8'), 'eth1');
    checkTrace(r1.trace, r1.result.trie);
    assert.equal(r1.result.created, 8);
    assert.ok(r1.result.inserted);
    t = r1.result.trie;
    const r2 = lpm.insert(t, P('10.0.0.0/8'), 'eth2');
    assert.equal(r2.result.replaced, 'eth1');
    assert.equal(r2.result.inserted, false);
    assert.equal(lpm.lookup(r2.result.trie, A('10.9.9.9')).result.nextHop, 'eth2');
    assert.equal(lpm.stats(r2.result.trie).routes, 1);
    checkTrace(r2.trace, r2.result.trie);
    const r3 = lpm.insert(r2.result.trie, P('10.0.0.0/8'), 'eth2');
    assert.equal(r3.result.trie, r2.result.trie, 'same route again: unchanged');
    const r4 = lpm.insert(lpm.fromTable([R('10.1.0.0/16', 'a')]), P('10.0.0.0/8'), 'b');
    assert.equal(r4.result.created, 0, 'an existing branch node gets the route');
    const r5 = lpm.insert(lpm.emptyTrie(), P('0.0.0.0/0'), 'eth0');
    assert.equal(r5.result.created, 0);
    assert.equal(r5.result.trie.route.nextHop, 'eth0', 'the default route lives at the root');
    assert.throws(() => lpm.insert(t, { addr: A('10.1.2.3'), len: 8 }, 'x'), lpm.LpmError);
    assert.throws(() => lpm.insert(t, P('10.0.0.0/8'), 'bad hop'), lpm.LpmError);
  });

  test('delete prunes empty branches (the page example)', () => {
    const isp = lpm.parseTable(lpm.PRESETS.isp.table).routes;
    const t = lpm.fromTable(isp);
    const { result, trace } = lpm.remove(t, P('203.0.113.200/32'));
    assert.ok(result.removed);
    assert.equal(result.pruned, 7, 'page: seven nodes pruned');
    assert.ok(lpm.equals(result.trie, lpm.fromTable(lpm.tableRemove(isp, P('203.0.113.200/32')))));
    assert.ok(lpm.isValidTrie(result.trie));
    checkTrace(trace, result.trie);
    assert.match(trace[trace.length - 1].message, /203\.0\.113\.128\/25 stays because it holds a route/);
    // not present / branch node only
    const miss = lpm.remove(t, P('203.0.113.201/32'));
    assert.equal(miss.result.removed, false);
    assert.equal(miss.result.trie, t);
    const branch = lpm.remove(t, P('203.0.113.0/25'));
    assert.equal(branch.result.removed, false);
    const root = lpm.remove(t, P('0.0.0.0/0'));
    assert.ok(root.result.removed && root.result.trie.route === null && root.result.pruned === 0);
    const last = lpm.remove(lpm.fromTable([R('192.0.2.0/24', 'x')]), P('192.0.2.0/24'));
    assert.equal(last.result.pruned, 24);
    assert.ok(lpm.equals(last.result.trie, lpm.emptyTrie()), 'removing the only route leaves just the root');
  });

  test('random insert/delete sequences: always equal to a trie built from scratch, no empty nodes left', () => {
    const rng = mulberry32(4242);
    for (let round = 0; round < 120; round++) {
      let table = Object.freeze([]);
      let trie = lpm.emptyTrie();
      const pool = randomTable(rng, 30);
      for (let step = 0; step < 40; step++) {
        const r = pool[randInt(rng, 0, pool.length - 1)];
        const has = table.some((x) => lpm.prefixEquals(x.prefix, r.prefix));
        let out;
        if (has && rng() < 0.55) {
          out = lpm.remove(trie, r.prefix);
          table = lpm.tableRemove(table, r.prefix);
          assert.ok(out.result.removed);
        } else {
          const hop = rng() < 0.3 ? `h${randInt(rng, 0, 9)}` : r.nextHop;
          out = lpm.insert(trie, r.prefix, hop);
          table = lpm.tableInsert(table, Object.freeze({ prefix: r.prefix, nextHop: hop }));
        }
        trie = out.result.trie;
        assert.ok(lpm.isValidTrie(trie), 'no empty leaves after any operation');
        assert.ok(lpm.equals(trie, lpm.fromTable(table)), 'same as rebuilding from the remaining table');
        assert.ok(lpm.equals(trie, lpm.fromTable(shuffle(rng, table))), 'insertion order does not matter');
        if (step % 7 === 0) checkTrace(out.trace, trie);
      }
      // delete everything in random order: back to the bare root
      for (const r of shuffle(rng, table)) trie = lpm.remove(trie, r.prefix).result.trie;
      assert.ok(lpm.equals(trie, lpm.emptyTrie()));
    }
  });

  test('node count bound: at most 1 + sum of prefix lengths', () => {
    const rng = mulberry32(8);
    for (let i = 0; i < 100; i++) {
      const routes = randomTable(rng, randInt(rng, 0, 24));
      const s = lpm.stats(lpm.fromTable(routes));
      assert.ok(s.nodes <= 1 + routes.reduce((a, r) => a + r.prefix.len, 0));
      assert.equal(s.depth, routes.length ? Math.max(...routes.map((r) => r.prefix.len)) : 0);
    }
  });
});

describe('display helpers', () => {
  const count = (d) => (d ? 1 + count(d.left) + count(d.right) : 0);
  test('compressed drawing keeps exactly the root, route nodes and branching nodes', () => {
    const rng = mulberry32(31);
    for (let i = 0; i < 80; i++) {
      const trie = lpm.fromTable(randomTable(rng, randInt(rng, 0, 20)));
      const full = lpm.displayTree(trie);
      assert.equal(count(full), lpm.countNodes(trie));
      const comp = lpm.displayTree(trie, { compress: true });
      const keep = [...keysOf(trie).values()].filter((n) => n.bits === '' || n.route || (n.zero && n.one)).length;
      assert.equal(count(comp), keep);
      const walk = (d, parentBits) => {
        if (!d) return;
        if (d.bits !== '') assert.equal(d.bits, parentBits + d.edgeBits, 'edge bits spell the path');
        if (d.left) assert.equal(d.left.edgeBits[0], '0');
        if (d.right) assert.equal(d.right.edgeBits[0], '1');
        walk(d.left, d.bits); walk(d.right, d.bits);
      };
      walk(comp, '');
    }
  });

  test('projected highlight moves hidden roles onto the compressed edge', () => {
    const trie = lpm.fromTable(lpm.parseTable(lpm.PRESETS.isp.table).routes);
    const comp = lpm.displayTree(trie, { compress: true });
    const { trace } = lpm.lookup(trie, A('203.0.113.150'));
    const mid = lpm.projectHighlight(comp, trace[10].highlight); // 10 bits in: inside a compressed edge
    const [[edgeKey, role]] = Object.entries(mid.edgeRoles);
    assert.equal(role, 'active');
    assert.ok(mid.edgeProgress[edgeKey].read > 0 && mid.edgeProgress[edgeKey].read < mid.edgeProgress[edgeKey].total);
    const shown = new Set(); const w = (d) => { if (d) { shown.add(d.key); w(d.left); w(d.right); } }; w(comp);
    for (const k of Object.keys(mid.nodes)) assert.ok(shown.has(k));
    for (const k of mid.path) assert.ok(shown.has(k));
    const end = lpm.projectHighlight(comp, trace[trace.length - 1].highlight);
    assert.equal(end.nodes['n1100101100000000011100011'], 'found');
  });
});
