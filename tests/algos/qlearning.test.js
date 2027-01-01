import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as ql from '../../cs/algos/qlearning.js';

const close = (a, b, tol = 1e-12) => Math.abs(a - b) <= tol;
const classic = (over = {}) => ql.makeWorld({ ...ql.PRESETS.classic, ...over });
const idx = (w, r, c) => r * w.cols + c;
const UP = 0, RIGHT = 1, DOWN = 2, LEFT = 3;

/** Build a Q table from {[s*4+a]: value}. */
function qWith(w, entries) {
  const Q = new Array(w.cells.length * 4).fill(0);
  for (const [k, v] of Object.entries(entries)) Q[Number(k)] = v;
  return Object.freeze(Q);
}

/** Every frame frozen, well-formed, highlights valid cells; the last equals the result. */
function checkTrace(w, trace, resultQ) {
  assert.ok(Array.isArray(trace) && trace.length > 0);
  assert.ok(Object.isFrozen(trace), 'trace array frozen');
  const n = w.cells.length;
  for (const [i, f] of trace.entries()) {
    assert.ok(Object.isFrozen(f) && Object.isFrozen(f.Q) && Object.isFrozen(f.highlight), `frame ${i} frozen`);
    assert.equal(f.Q.length, n * 4);
    assert.ok(f.Q.every(Number.isFinite), `frame ${i}: finite Q`);
    for (let s = 0; s < n; s++) if (!ql.isDecision(w, s)) for (let a = 0; a < 4; a++) assert.equal(f.Q[s * 4 + a], 0, `frame ${i}: walls/terminals keep Q = 0`);
    assert.ok(Number.isInteger(f.agent) && f.agent >= 0 && f.agent < n && !ql.isWall(w, f.agent), `frame ${i}: agent on an open cell`);
    assert.equal(typeof f.message, 'string');
    assert.ok(f.message.length > 15, `frame ${i}: a real message`);
    const hl = f.highlight;
    for (const k of ['cell', 'next']) if (hl[k] != null) assert.ok(hl[k] >= 0 && hl[k] < n && !ql.isWall(w, hl[k]), `frame ${i}: highlight.${k} valid`);
    if (hl.q) {
      assert.ok(ql.isDecision(w, hl.q.s) && hl.q.a >= 0 && hl.q.a < 4, `frame ${i}: updated entry is a real state-action pair`);
      if (i > 0) {
        // only the highlighted entry changed since the previous frame
        for (let j = 0; j < n * 4; j++) if (j !== hl.q.s * 4 + hl.q.a) assert.equal(f.Q[j], trace[i - 1].Q[j], `frame ${i}: only Q(s,a) changes`);
      }
    }
  }
  assert.deepEqual([...trace[trace.length - 1].Q], [...resultQ], 'last frame equals the result');
}

describe('world model', () => {
  test('layout validation', () => {
    assert.throws(() => ql.makeWorld({ layout: ['..G', '...'] }), /start/);
    assert.throws(() => ql.makeWorld({ layout: ['S.G', '..'] }), /same length/);
    assert.throws(() => ql.makeWorld({ layout: ['S.X'] }), /Unknown/);
    assert.throws(() => ql.makeWorld({ layout: ['SS'] }), /exactly one/);
    for (const p of Object.values(ql.PRESETS)) assert.equal(ql.validateLayout([...p.layout]), null);
  });

  test('classic 4×3 world: walls and edges block, rewards are paid on entry', () => {
    const w = classic();
    assert.equal(w.rows, 3); assert.equal(w.cols, 4);
    assert.equal(w.start, idx(w, 2, 0));
    assert.equal(ql.moveFrom(w, idx(w, 2, 0), LEFT), idx(w, 2, 0), 'edge blocks');
    assert.equal(ql.moveFrom(w, idx(w, 1, 0), RIGHT), idx(w, 1, 0), 'wall at (1,1) blocks');
    assert.equal(ql.moveFrom(w, idx(w, 0, 2), RIGHT), idx(w, 0, 3));
    assert.equal(ql.rewardFor(w, idx(w, 0, 3)), 1);
    assert.equal(ql.rewardFor(w, idx(w, 1, 3)), -1);
    assert.equal(ql.rewardFor(w, idx(w, 0, 0)), -0.04);
    assert.ok(ql.isTerminal(w, idx(w, 0, 3)) && ql.isTerminal(w, idx(w, 1, 3)));
    assert.deepEqual(ql.decisionStates(w).length, 9);
  });

  test('transition probabilities sum to 1 and never enter a wall (all presets, slip 0..0.5)', () => {
    for (const p of Object.values(ql.PRESETS)) {
      for (const slip of [0, 0.1, 0.2, 0.5]) {
        const w = ql.makeWorld({ ...p, slip });
        for (const s of ql.decisionStates(w)) for (let a = 0; a < 4; a++) {
          const ts = ql.transitions(w, s, a);
          assert.ok(close(ts.reduce((t, x) => t + x.prob, 0), 1, 1e-12), 'probabilities sum to 1');
          for (const t of ts) { assert.ok(!ql.isWall(w, t.next)); assert.ok(t.prob > 0); }
          assert.equal(new Set(ts.map((t) => t.next)).size, ts.length, 'outcomes merged by next state');
        }
      }
    }
  });

  test('slippery 0.2 is the textbook 0.8 / 0.1 / 0.1 model', () => {
    const w = classic({ slip: 0.2 });
    // from (2,2) trying up: 0.8 up to (1,2), 0.1 right to (2,3), 0.1 left to (2,1)
    const ts = Object.fromEntries(ql.transitions(w, idx(w, 2, 2), UP).map((t) => [t.next, t.prob]));
    assert.ok(close(ts[idx(w, 1, 2)], 0.8) && close(ts[idx(w, 2, 3)], 0.1) && close(ts[idx(w, 2, 1)], 0.1));
  });

  test('sampled steps match the transition probabilities and never enter walls', () => {
    const w = ql.makeWorld({ ...ql.PRESETS.maze, slip: 0.3 });
    const rng = ql.mulberry32(7);
    const s = idx(w, 2, 2), a = RIGHT;
    const counts = new Map();
    const N = 40000;
    for (let i = 0; i < N; i++) {
      const st = ql.sampleStep(w, s, a, rng);
      assert.ok(!ql.isWall(w, st.next));
      counts.set(st.next, (counts.get(st.next) || 0) + 1);
    }
    for (const t of ql.transitions(w, s, a)) assert.ok(Math.abs((counts.get(t.next) || 0) / N - t.prob) < 0.012, `empirical ≈ ${t.prob}`);
    // random walk over many states: never in a wall
    let cur = w.start;
    for (let i = 0; i < 20000; i++) {
      const st = ql.sampleStep(w, cur, Math.floor(rng() * 4), rng);
      assert.ok(!ql.isWall(w, st.next));
      cur = st.done ? w.start : st.next;
    }
  });
});

describe('the update rule', () => {
  test('matches hand-computed numbers', () => {
    // Q(s,a) ← 0.12 + 0.5·[−0.04 + 0.9·0.80 − 0.12] = 0.12 + 0.5·0.56 = 0.40
    const u = ql.qUpdate({ q: 0.12, reward: -0.04, maxNext: 0.8, alpha: 0.5, gamma: 0.9, terminal: false });
    assert.ok(close(u.target, 0.68)); assert.ok(close(u.tdError, 0.56)); assert.ok(close(u.value, 0.4));
    // the page's worked example: −0.02 + 0.5·[−0.04 + 0.9·0.5 + 0.02] = 0.195
    assert.ok(close(ql.qUpdate({ q: -0.02, reward: -0.04, maxNext: 0.5, alpha: 0.5, gamma: 0.9, terminal: false }).value, 0.195));
    // α = 1 replaces the value by the target, α = 0 changes nothing
    assert.ok(close(ql.qUpdate({ q: 3, reward: 1, maxNext: 2, alpha: 1, gamma: 0.5, terminal: false }).value, 2));
    assert.equal(ql.qUpdate({ q: 3, reward: 1, maxNext: 2, alpha: 0, gamma: 0.5, terminal: false }).value, 3);
  });

  test('terminal transitions do not bootstrap', () => {
    const u = ql.qUpdate({ q: 0.2, reward: 1, maxNext: 123, alpha: 0.5, gamma: 0.9, terminal: true });
    assert.ok(close(u.target, 1)); assert.ok(close(u.value, 0.6));
  });

  test('inside an episode: first step from zeros gives −0.02, the goal step gives α·r', () => {
    const w = classic();
    // ε = 0 with ties broken at random: look for the (0,2) → goal update in some seeded episode
    let sawGoal = false;
    for (let seed = 1; seed < 40 && !sawGoal; seed++) {
      const { trace } = ql.runEpisode(w, ql.zeroQ(w), { alpha: 0.5, gamma: 0.9, epsilon: 0 }, ql.mulberry32(seed));
      const first = trace[1];
      if (first.highlight.next !== first.highlight.cell) assert.ok(close(first.Q[first.highlight.q.s * 4 + first.highlight.q.a], -0.02));
      for (const f of trace) {
        if (f.kind === 'step' && f.highlight.outcome === 'G' && f.highlight.cell === idx(w, 0, 2)) {
          const prev = trace[trace.indexOf(f) - 1].Q[idx(w, 0, 2) * 4 + RIGHT];
          assert.ok(close(f.Q[idx(w, 0, 2) * 4 + RIGHT], prev + 0.5 * (1 - prev)), 'goal update uses r only');
          assert.match(f.message, /terminal: no bootstrap/);
          sawGoal = true;
        }
      }
    }
    assert.ok(sawGoal, 'some seeded episode reaches the goal from (0,2)');
  });

  test('a large value stored on a terminal state is ignored', () => {
    const w = classic();
    const goal = idx(w, 0, 3);
    const Q = qWith(w, { [goal * 4 + UP]: 50 }); // should never be read
    const { trace } = ql.runEpisode(w, Q, { alpha: 1, gamma: 0.9, epsilon: 1 }, ql.mulberry32(3), { trace: true });
    for (const f of trace) if (f.highlight.outcome === 'G') assert.ok(close(f.Q[f.highlight.q.s * 4 + f.highlight.q.a], 1), 'target is r = 1');
  });

  test('time-outs are not terminal: the last update still bootstraps', () => {
    const w = classic();
    const Q = qWith(w, Object.fromEntries([0, 1, 2, 3].map((a) => [idx(w, 1, 0) * 4 + a, 1])));
    // one step only: from the start, greedy by ties; with maxSteps 1 the episode times out after one move
    const { result, trace } = ql.runEpisode(w, Q, { alpha: 1, gamma: 0.9, epsilon: 0, maxSteps: 1 }, ql.mulberry32(1));
    assert.equal(result.outcome, 'timeout');
    const f = trace[1];
    if (f.highlight.next === idx(w, 1, 0)) assert.ok(close(f.Q[f.highlight.q.s * 4 + f.highlight.q.a], -0.04 + 0.9 * 1));
    assert.match(trace[trace.length - 1].message, /time-out/);
  });
});

describe('ε-greedy', () => {
  test('ε = 0 is greedy (random among ties only)', () => {
    const w = classic();
    const s = idx(w, 2, 0);
    const rng = ql.mulberry32(11);
    const Q1 = qWith(w, { [s * 4 + DOWN]: 0.3 });
    for (let i = 0; i < 2000; i++) assert.equal(ql.chooseAction(Q1, s, 0, rng).action, DOWN);
    const Q2 = qWith(w, { [s * 4 + UP]: 0.3, [s * 4 + LEFT]: 0.3 });
    const seen = new Set();
    for (let i = 0; i < 2000; i++) { const a = ql.chooseAction(Q2, s, 0, rng).action; assert.ok(a === UP || a === LEFT); seen.add(a); }
    assert.equal(seen.size, 2, 'ties broken both ways');
  });

  test('ε = 1 is uniformly random', () => {
    const w = classic();
    const s = idx(w, 2, 0);
    const Q = qWith(w, { [s * 4 + RIGHT]: 5 });
    const rng = ql.mulberry32(5);
    const N = 40000;
    const c = [0, 0, 0, 0];
    for (let i = 0; i < N; i++) c[ql.chooseAction(Q, s, 1, rng).action]++;
    for (const k of c) assert.ok(Math.abs(k / N - 0.25) < 0.01, `≈ 1/4 each, got ${k / N}`);
  });

  test('ε = 0.2 takes a non-greedy action about 15% of the time (as the page says)', () => {
    const w = classic();
    const s = idx(w, 2, 0);
    const Q = qWith(w, { [s * 4 + RIGHT]: 5 });
    const rng = ql.mulberry32(9);
    const N = 40000;
    let other = 0;
    for (let i = 0; i < N; i++) if (ql.chooseAction(Q, s, 0.2, rng).action !== RIGHT) other++;
    assert.ok(Math.abs(other / N - 0.15) < 0.01);
  });
});

describe('episodes and traces', () => {
  test('seeded runs are reproducible', () => {
    for (const id of Object.keys(ql.PRESETS)) {
      const w = ql.makeWorld({ ...ql.PRESETS[id], slip: 0.2 });
      const run = () => ql.train(w, ql.zeroQ(w), { alpha: 0.5, gamma: 0.9, epsilon: 0.3 }, ql.mulberry32(42), 60);
      assert.deepEqual([...run().result.Q], [...run().result.Q]);
      const ep = () => ql.runEpisode(w, ql.zeroQ(w), { alpha: 0.5, gamma: 0.9, epsilon: 0.3 }, ql.mulberry32(8));
      assert.deepEqual(ep().trace.map((f) => f.message), ep().trace.map((f) => f.message));
    }
  });

  test('traces are valid for every preset, deterministic and slippery', () => {
    for (const id of Object.keys(ql.PRESETS)) for (const slip of [0, 0.2]) {
      const w = ql.makeWorld({ ...ql.PRESETS[id], slip });
      const rng = ql.mulberry32(100);
      let Q = ql.zeroQ(w);
      for (let e = 1; e <= 8; e++) {
        const { result, trace } = ql.runEpisode(w, Q, { alpha: 0.5, gamma: 0.9, epsilon: 0.3 }, rng, { episode: e });
        checkTrace(w, trace, result.Q);
        assert.equal(trace[0].kind, 'start'); assert.equal(trace[trace.length - 1].kind, 'end');
        assert.equal(trace.filter((f) => f.kind === 'step').length, result.steps);
        assert.ok(result.steps <= ql.defaultMaxSteps(w));
        const sum = trace.filter((f) => f.kind === 'step').reduce((t, f) => t + ql.rewardFor(w, f.agent), 0);
        assert.ok(close(sum, result.ret, 1e-9), 'return is the sum of rewards');
        Q = result.Q;
      }
      const tr = ql.train(w, Q, { alpha: 0.5, gamma: 0.9, epsilon: 0.3 }, rng, 50, { optimal: ql.valueIteration(w, 0.9) });
      checkTrace(w, tr.trace, tr.result.Q);
      assert.ok(tr.trace.length <= 21, 'summary frames only');
      assert.equal(tr.result.episodes.length, 50);
    }
  });

  test('the same episode with and without a trace learns the same table', () => {
    const w = classic({ slip: 0.2 });
    const a = ql.runEpisode(w, ql.zeroQ(w), { alpha: 0.5, gamma: 0.9, epsilon: 0.4 }, ql.mulberry32(77));
    const b = ql.runEpisode(w, ql.zeroQ(w), { alpha: 0.5, gamma: 0.9, epsilon: 0.4 }, ql.mulberry32(77), { trace: false });
    assert.deepEqual([...a.result.Q], [...b.result.Q]);
    assert.equal(b.trace.length, 0);
  });

  test('ε decay in train', () => {
    const w = classic();
    const { result } = ql.train(w, ql.zeroQ(w), { alpha: 0.5, gamma: 0.9, epsilon: 0.5, epsilonDecay: 0.9, epsilonMin: 0.2 }, ql.mulberry32(1), 20);
    assert.ok(close(result.episodes[0].epsilon, 0.5));
    assert.ok(close(result.episodes[1].epsilon, 0.45));
    assert.ok(close(result.epsilon, 0.2), 'floored at epsilonMin');
  });

  test('messages show the update with its numbers', () => {
    const w = classic();
    const { trace } = ql.runEpisode(w, ql.zeroQ(w), { alpha: 0.5, gamma: 0.9, epsilon: 0.2 }, ql.mulberry32(3));
    assert.match(trace[1].message, /Q\(\d,\d,[↑→↓←]\) ← 0\.00 \+ 0\.5·\[−0\.04 \+ 0\.9·0\.00 − 0\.00\] = −0\.02/);
  });
});

describe('value iteration and convergence', () => {
  test('Q* satisfies the Bellman optimality equation (all presets, slippery too)', () => {
    for (const p of Object.values(ql.PRESETS)) for (const slip of [0, 0.2]) for (const gamma of [0.5, 0.9, 0.99]) {
      const w = ql.makeWorld({ ...p, slip });
      const vi = ql.valueIteration(w, gamma);
      assert.ok(vi.converged, 'converged');
      assert.ok(ql.bellmanResidual(w, vi.Q, gamma) < 1e-8, 'Bellman residual ≈ 0');
      for (const s of ql.decisionStates(w)) assert.ok(vi.policy[s].length >= 1);
    }
  });

  test('classic 4×3, deterministic, γ = 0.9: the numbers quoted on the page', () => {
    const w = classic();
    const vi = ql.valueIteration(w, 0.9);
    assert.ok(close(ql.qOf(vi.Q, idx(w, 0, 2), RIGHT), 1, 1e-9));
    assert.ok(close(ql.qOf(vi.Q, idx(w, 1, 2), UP), 0.86, 1e-9));
    assert.ok(close(ql.qOf(vi.Q, idx(w, 1, 2), RIGHT), -1, 1e-9));
    const vStart = -0.04 * (1 + 0.9 + 0.81 + 0.729) + 0.9 ** 4;
    assert.ok(close(vi.V[w.start], vStart, 1e-9));
    assert.equal(vStart.toFixed(2), '0.52');
  });

  test('positive step reward with γ = 0.99: wandering (worth ≈ 10) beats the +1 goal', () => {
    const w = classic({ stepReward: 0.1 });
    const vi = ql.valueIteration(w, 0.99);
    assert.ok(Math.abs(vi.V[w.start] - 10) < 1e-6);
    assert.ok(!vi.policy[idx(w, 0, 2)].includes(RIGHT), 'the optimal policy never steps into the goal');
  });

  test('slippery moves change the optimal policy of the 4×3 world at γ = 0.95: (2,1) turns from → to ←', () => {
    const det = ql.valueIteration(classic(), 0.95), slip = ql.valueIteration(classic({ slip: 0.2 }), 0.95);
    const w = classic();
    assert.deepEqual([...det.policy[idx(w, 2, 1)]], [RIGHT]);
    assert.deepEqual([...slip.policy[idx(w, 2, 1)]], [LEFT]);
  });

  test('Q-learning with random exploration reaches Q* on the deterministic 4×3 world (off-policy)', () => {
    const w = classic();
    const vi = ql.valueIteration(w, 0.9);
    for (const seed of [1, 2, 3]) {
      const { result } = ql.train(w, ql.zeroQ(w), { alpha: 0.5, gamma: 0.9, epsilon: 1 }, ql.mulberry32(seed), 3000);
      assert.ok(ql.maxAbsDiff(w, result.Q, vi.Q) < 1e-3, `max|Q − Q*| small (seed ${seed})`);
      const agree = ql.policyAgreement(w, result.Q, vi);
      assert.equal(agree.match, agree.total, 'greedy policy is optimal in every cell');
    }
  });

  test('ε-greedy with ε = 0.2 also ends with the optimal greedy policy on the 4×3 world', () => {
    const w = classic();
    const vi = ql.valueIteration(w, 0.9);
    for (const seed of [1, 2, 3]) {
      const { result } = ql.train(w, ql.zeroQ(w), { alpha: 0.5, gamma: 0.9, epsilon: 0.2 }, ql.mulberry32(seed), 3000);
      const agree = ql.policyAgreement(w, result.Q, vi);
      assert.equal(agree.match, agree.total, `seed ${seed}`);
    }
  });

  test('random exploration reaches Q* on the maze and the blank room too', () => {
    for (const id of ['maze', 'blank']) {
      const p = ql.PRESETS[id];
      const w = ql.makeWorld(p);
      const vi = ql.valueIteration(w, p.params.gamma);
      const { result } = ql.train(w, ql.zeroQ(w), { ...p.params, epsilon: 1, maxSteps: 400 }, ql.mulberry32(5), 4000);
      assert.ok(ql.maxAbsDiff(w, result.Q, vi.Q) < 1e-3, id);
      const agree = ql.policyAgreement(w, result.Q, vi);
      assert.equal(agree.match, agree.total, id);
    }
  });

  test('maze: even ε = 0 finds the 10-move route (zeros are optimistic under a step cost)', () => {
    const p = ql.PRESETS.maze;
    const w = ql.makeWorld(p);
    for (const seed of [1, 2, 3, 4]) {
      const { result } = ql.train(w, ql.zeroQ(w), { ...p.params, epsilon: 0 }, ql.mulberry32(seed), 300);
      assert.equal(result.episodes.at(-1).steps, 10, `seed ${seed}`);
      assert.equal(result.episodes.at(-1).outcome, 'goal');
    }
  });

  test('cliff walk with ε = 0.1: edge-hugging greedy path, but frequent falls while exploring', () => {
    const p = ql.PRESETS.cliff;
    const w = ql.makeWorld(p);
    const { result } = ql.train(w, ql.zeroQ(w), { alpha: 0.5, gamma: 0.99, epsilon: 0.1 }, ql.mulberry32(1), 1000);
    // greedy path from the start: up once, then right along row 2, then down into the goal (13 moves)
    let s = w.start, steps = 0;
    const seen = new Set();
    while (!ql.isTerminal(w, s) && steps < 100 && !seen.has(s)) { seen.add(s); s = ql.moveFrom(w, s, ql.greedyActions(result.Q, s, 1e-12)[0]); steps++; }
    assert.equal(w.cells[s], 'G'); assert.equal(steps, 13);
    const last = result.episodes.slice(-200);
    const falls = last.filter((e) => e.outcome === 'pit').length / last.length;
    assert.ok(falls > 0.12 && falls < 0.4, `roughly one in four falls, got ${falls}`);
    const avg = last.reduce((t, e) => t + e.ret, 0) / last.length;
    assert.ok(avg < -20, 'learning curve well below the optimal −13');
  });
});

describe('editing helpers', () => {
  test('cycleCell cycles empty → wall → goal → pit → empty and refuses the start', () => {
    let w = classic();
    const s = idx(w, 2, 1);
    const seq = [];
    for (let i = 0; i < 4; i++) { w = ql.cycleCell(w, s); seq.push(w.cells[s]); }
    assert.deepEqual(seq, ['#', 'G', 'P', '.']);
    assert.equal(ql.cycleCell(w, w.start), null);
  });

  test('setStart moves the start', () => {
    const w = ql.setStart(classic(), 0);
    assert.equal(w.start, 0);
    assert.equal(w.cells.filter((c) => c === 'S').length, 1);
  });

  test('fmt uses a real minus and no negative zero', () => {
    assert.equal(ql.fmt(-0.02), '−0.02');
    assert.equal(ql.fmt(-0.001), '0.00');
    assert.equal(ql.fmtParam(0.5), '0.5');
    assert.equal(ql.fmtSigned(1), '+1.00');
  });
});
