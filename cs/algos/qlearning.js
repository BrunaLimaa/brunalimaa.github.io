/**
 * qlearning.js — tabular Q-learning on a gridworld MDP. Pure, DOM-free and
 * deterministic for a given seed (all randomness comes from an injected `rng`).
 *
 * World
 *   makeWorld({ layout, stepReward, goalReward, pitReward, slip })
 *   layout: array of equal-length strings, one per row (top row first):
 *     "." empty   "#" wall   "G" goal (terminal)   "P" pit (terminal)   "S" start (exactly one)
 *   Rewards are paid for the cell you ENTER: goalReward, pitReward, otherwise stepReward
 *   (bumping into a wall or the edge keeps you in place and still costs stepReward).
 *   slip: probability that the move goes sideways instead, split evenly between the two
 *   perpendicular directions (slip 0.2 = the textbook 0.8 / 0.1 / 0.1 model).
 *
 * States are cell indices s = row * cols + col. Actions: 0 up, 1 right, 2 down, 3 left.
 * Q is a flat frozen array of length cells * 4 (Q[s * 4 + a]); walls and terminal
 * cells keep Q = 0 forever (terminal states have no future, so nothing bootstraps from them).
 *
 * Learning
 *   runEpisode(world, Q, params, rng)   -> { result, trace }   one frame per update
 *   train(world, Q, params, rng, n)     -> { result, trace }   summary frames only
 *   valueIteration(world, gamma)        -> exact Q* for comparison
 *
 * Trace frames are frozen snapshots:
 *   { kind, Q, agent, episode, step, epsilon, ret, highlight, message }
 *   highlight: { cell, next, action, q: { s, a } | null, explored, slipped, outcome } (all optional)
 */

export const ACTIONS = Object.freeze([
  Object.freeze({ id: 0, name: 'up', arrow: '↑', dr: -1, dc: 0 }),
  Object.freeze({ id: 1, name: 'right', arrow: '→', dr: 0, dc: 1 }),
  Object.freeze({ id: 2, name: 'down', arrow: '↓', dr: 1, dc: 0 }),
  Object.freeze({ id: 3, name: 'left', arrow: '←', dr: 0, dc: -1 }),
]);
export const NA = ACTIONS.length;
export const CELL_TYPES = Object.freeze(['.', '#', 'G', 'P', 'S']);
export const CELL_NAMES = Object.freeze({ '.': 'empty', '#': 'wall', G: 'goal', P: 'pit', S: 'start' });
export const MAX_SIDE = 14;
export const MAX_GAMMA = 0.99;

/* ------------------------------------------------------------------ */
/* seeded PRNG                                                          */
/* ------------------------------------------------------------------ */
/** mulberry32: tiny, fast, good enough for teaching demos. Returns () => [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* world                                                                */
/* ------------------------------------------------------------------ */
const num = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);

export function validateLayout(layout) {
  if (!Array.isArray(layout) || !layout.length) return 'The grid needs at least one row.';
  const cols = layout[0].length;
  if (!cols) return 'The grid needs at least one column.';
  if (layout.length > MAX_SIDE || cols > MAX_SIDE) return `The grid can be at most ${MAX_SIDE} × ${MAX_SIDE}.`;
  let starts = 0;
  for (const row of layout) {
    if (typeof row !== 'string' || row.length !== cols) return 'Every row must have the same length.';
    for (const ch of row) {
      if (!CELL_TYPES.includes(ch)) return `Unknown cell "${ch}".`;
      if (ch === 'S') starts++;
    }
  }
  if (starts !== 1) return 'The grid needs exactly one start cell.';
  return null;
}

export function makeWorld({ layout, stepReward = -0.04, goalReward = 1, pitReward = -1, slip = 0 } = {}) {
  const err = validateLayout(layout);
  if (err) throw new Error(`makeWorld: ${err}`);
  const rows = layout.length, cols = layout[0].length;
  const cells = Object.freeze(layout.join('').split(''));
  const p = Math.min(1, Math.max(0, num(slip, 0)));
  return Object.freeze({
    rows, cols, cells,
    start: cells.indexOf('S'),
    stepReward: num(stepReward, -0.04),
    goalReward: num(goalReward, 1),
    pitReward: num(pitReward, -1),
    slip: p,
  });
}

export const layoutOf = (world) => Array.from({ length: world.rows }, (_, r) => world.cells.slice(r * world.cols, (r + 1) * world.cols).join(''));
export const rc = (world, s) => [Math.floor(s / world.cols), s % world.cols];
export const isWall = (world, s) => world.cells[s] === '#';
export const isTerminal = (world, s) => world.cells[s] === 'G' || world.cells[s] === 'P';
/** States where the agent can act (not a wall, not terminal). */
export const isDecision = (world, s) => !isWall(world, s) && !isTerminal(world, s);
export const decisionStates = (world) => world.cells.map((_, s) => s).filter((s) => isDecision(world, s));

export function rewardFor(world, s) {
  const c = world.cells[s];
  return c === 'G' ? world.goalReward : c === 'P' ? world.pitReward : world.stepReward;
}

/** Deterministic effect of moving in direction d from s (walls and edges block). */
export function moveFrom(world, s, d) {
  const [r, c] = rc(world, s);
  const nr = r + ACTIONS[d].dr, nc = c + ACTIONS[d].dc;
  if (nr < 0 || nc < 0 || nr >= world.rows || nc >= world.cols) return s;
  const t = nr * world.cols + nc;
  return isWall(world, t) ? s : t;
}

/** The directions actually taken when trying action a, with their probabilities. */
export function outcomes(world, a) {
  if (world.slip <= 0) return [{ dir: a, prob: 1 }];
  const side = world.slip / 2;
  const list = [{ dir: a, prob: 1 - world.slip }, { dir: (a + 1) % NA, prob: side }, { dir: (a + 3) % NA, prob: side }];
  return list.filter((o) => o.prob > 0);
}

/** p(s', r | s, a), merged by next state. Sums to 1. */
export function transitions(world, s, a) {
  const merged = new Map();
  for (const o of outcomes(world, a)) {
    const next = moveFrom(world, s, o.dir);
    merged.set(next, (merged.get(next) || 0) + o.prob);
  }
  return [...merged].map(([next, prob]) => ({ next, prob, reward: rewardFor(world, next) }));
}

/** Sample one environment step. */
export function sampleStep(world, s, a, rng) {
  let dir = a;
  if (world.slip > 0) {
    const u = rng();
    if (u >= 1 - world.slip) dir = u < 1 - world.slip / 2 ? (a + 1) % NA : (a + 3) % NA;
  }
  const next = moveFrom(world, s, dir);
  return { next, dir, slipped: dir !== a, reward: rewardFor(world, next), done: isTerminal(world, next) };
}

/* ------------------------------------------------------------------ */
/* action values                                                        */
/* ------------------------------------------------------------------ */
export const zeroQ = (world) => Object.freeze(new Array(world.cells.length * NA).fill(0));
export const qOf = (Q, s, a) => Q[s * NA + a];
export const rowOf = (Q, s) => Q.slice(s * NA, s * NA + NA);
export function maxQ(Q, s) {
  let m = -Infinity;
  for (let a = 0; a < NA; a++) m = Math.max(m, Q[s * NA + a]);
  return m;
}
/** All actions whose value is within `tol` of the best (ties). */
export function greedyActions(Q, s, tol = 1e-9) {
  const m = maxQ(Q, s);
  const out = [];
  for (let a = 0; a < NA; a++) if (Q[s * NA + a] >= m - tol) out.push(a);
  return out;
}

/**
 * ε-greedy: with probability ε pick uniformly among ALL actions (the greedy one included),
 * otherwise pick a greedy action, breaking ties uniformly at random.
 */
export function chooseAction(Q, s, epsilon, rng) {
  if (epsilon > 0 && rng() < epsilon) return { action: Math.floor(rng() * NA), explored: true, tie: false };
  const best = greedyActions(Q, s, 1e-12);
  const action = best.length === 1 ? best[0] : best[Math.floor(rng() * best.length)];
  return { action, explored: false, tie: best.length > 1 };
}

/**
 * The Q-learning update for one transition:
 *   target = r                      if s' is terminal
 *          = r + γ · max_a' Q(s',a') otherwise
 *   δ = target − Q(s,a);   Q(s,a) ← Q(s,a) + α·δ
 */
export function qUpdate({ q, reward, maxNext, alpha, gamma, terminal }) {
  const future = terminal ? 0 : gamma * maxNext;
  const target = reward + future;
  const tdError = target - q;
  return { target, tdError, value: q + alpha * tdError, future };
}

/* ------------------------------------------------------------------ */
/* formatting                                                           */
/* ------------------------------------------------------------------ */
/** 2 decimals with a real minus sign; "-0.00" becomes "0.00". */
export function fmt(x, d = 2) {
  const s = Math.abs(x) < 0.5 * 10 ** -d ? (0).toFixed(d) : Math.abs(x).toFixed(d);
  return x < 0 && s !== (0).toFixed(d) ? `−${s}` : s;
}
/** Parameters (α, γ, ε) without trailing zeros: 0.5, 0.9, 0.05. */
export const fmtParam = (x) => String(Number(x.toFixed(3)));
export const fmtSigned = (x, d = 2) => (x > 0 ? `+${fmt(x, d)}` : fmt(x, d));
export const cellName = (world, s) => { const [r, c] = rc(world, s); return `(${r},${c})`; };
const qName = (world, s, a) => { const [r, c] = rc(world, s); return `Q(${r},${c},${ACTIONS[a].arrow})`; };

/* ------------------------------------------------------------------ */
/* episodes                                                             */
/* ------------------------------------------------------------------ */
export function defaultMaxSteps(world) { return Math.max(50, world.cells.length * 4); }

function normParams(world, p = {}) {
  return {
    alpha: Math.min(1, Math.max(0, num(p.alpha, 0.5))),
    gamma: Math.min(1, Math.max(0, num(p.gamma, 0.9))),
    epsilon: Math.min(1, Math.max(0, num(p.epsilon, 0.1))),
    maxSteps: Math.max(1, Math.floor(num(p.maxSteps, defaultMaxSteps(world)))),
  };
}

const freezeFrame = (f) => Object.freeze({ ...f, highlight: Object.freeze({ ...(f.highlight || {}), q: f.highlight?.q ? Object.freeze({ ...f.highlight.q }) : null }) });

/**
 * Run one episode from the start cell, learning as it goes.
 * @param {object} opts  { episode = 1, trace = true }
 * @returns {{ result: { Q, steps, ret, outcome: 'goal'|'pit'|'timeout', final }, trace }}
 */
export function runEpisode(world, Q0, params, rng, { episode = 1, trace: wantTrace = true } = {}) {
  const { alpha, gamma, epsilon, maxSteps } = normParams(world, params);
  const Q = Array.from(Q0);
  const trace = [];
  let s = world.start;
  let ret = 0;
  let steps = 0;
  let outcome = 'timeout';
  if (wantTrace) {
    trace.push(freezeFrame({ kind: 'start', Q: Object.freeze(Q.slice()), agent: s, episode, step: 0, epsilon, ret: 0,
      highlight: { cell: s },
      message: `Episode ${episode} starts at ${cellName(world, s)}. ε = ${fmtParam(epsilon)}: explore with probability ${fmtParam(epsilon)}, otherwise take the greedy action.` }));
  }
  if (isTerminal(world, s)) outcome = world.cells[s] === 'G' ? 'goal' : 'pit';
  while (!isTerminal(world, s) && steps < maxSteps) {
    const pick = chooseAction(Q, s, epsilon, rng);
    const a = pick.action;
    const env = sampleStep(world, s, a, rng);
    const i = s * NA + a;
    const old = Q[i];
    const mx = env.done ? 0 : maxQ(Q, env.next);
    const u = qUpdate({ q: old, reward: env.reward, maxNext: mx, alpha, gamma, terminal: env.done });
    Q[i] = u.value;
    ret += env.reward;
    steps++;
    if (wantTrace) {
      const how = pick.explored ? 'Explore' : pick.tie ? 'Greedy (tie, broken at random)' : 'Greedy';
      const where = env.next === s ? `bump and stay at ${cellName(world, s)}` : `land on ${cellName(world, env.next)}`;
      const slip = env.slipped ? `, slip ${ACTIONS[env.dir].arrow}` : '';
      const what = env.done ? (world.cells[env.next] === 'G' ? ' (goal)' : ' (pit)') : '';
      const formula = env.done
        ? `${qName(world, s, a)} ← ${fmt(old)} + ${fmtParam(alpha)}·[${fmt(env.reward)} − ${fmt(old)}] = ${fmt(u.value)} (terminal: no bootstrap)`
        : `${qName(world, s, a)} ← ${fmt(old)} + ${fmtParam(alpha)}·[${fmt(env.reward)} + ${fmtParam(gamma)}·${fmt(mx)} − ${fmt(old)}] = ${fmt(u.value)}`;
      trace.push(freezeFrame({ kind: 'step', Q: Object.freeze(Q.slice()), agent: env.next, episode, step: steps, epsilon, ret,
        highlight: { cell: s, next: env.next, action: a, dir: env.dir, q: { s, a }, explored: pick.explored, slipped: env.slipped, tdError: u.tdError, outcome: env.done ? world.cells[env.next] : null },
        message: `${how}: at ${cellName(world, s)} try ${ACTIONS[a].arrow}${slip}, ${where}${what}, r = ${fmt(env.reward)}. ${formula}` }));
    }
    s = env.next;
    if (env.done) outcome = world.cells[s] === 'G' ? 'goal' : 'pit';
  }
  const Qf = Object.freeze(Q);
  const endText = outcome === 'goal' ? `reached the goal in ${steps} step${steps === 1 ? '' : 's'}`
    : outcome === 'pit' ? `fell into a pit after ${steps} step${steps === 1 ? '' : 's'}`
      : `stopped at the ${maxSteps}-step limit (a time-out, not a terminal state)`;
  if (wantTrace) {
    trace.push(freezeFrame({ kind: 'end', Q: Qf, agent: s, episode, step: steps, epsilon, ret,
      highlight: { cell: s, outcome: outcome === 'timeout' ? null : world.cells[s] },
      message: `Episode ${episode} ${endText}. Sum of rewards: ${fmt(ret)}.` }));
  }
  return { result: { Q: Qf, steps, ret, outcome, final: s }, trace: Object.freeze(trace) };
}

/**
 * Run `n` episodes without per-step frames. ε can decay per episode:
 * ε_k = max(epsilonMin, ε · epsilonDecay^k) for the k-th episode of this call.
 * Emits at most ~`checkpoints` summary frames (plus the last), so players stay light.
 * @param {object} opts { startEpisode = 1, optimal (Q*, optional: adds policy agreement), checkpoints = 20 }
 */
export function train(world, Q0, params, rng, n, { startEpisode = 1, optimal = null, checkpoints = 20 } = {}) {
  const base = normParams(world, params);
  const decay = Math.min(1, Math.max(0, num(params?.epsilonDecay, 1)));
  const epsMin = Math.min(1, Math.max(0, num(params?.epsilonMin, 0)));
  const count = Math.max(0, Math.floor(n));
  const every = Math.max(1, Math.ceil(count / checkpoints));
  let Q = Q0;
  let eps = base.epsilon;
  let totalSteps = 0;
  const episodes = [];
  const trace = [];
  for (let k = 0; k < count; k++) {
    const ep = startEpisode + k;
    const { result } = runEpisode(world, Q, { ...base, epsilon: eps }, rng, { episode: ep, trace: false });
    Q = result.Q;
    totalSteps += result.steps;
    episodes.push(Object.freeze({ episode: ep, ret: result.ret, steps: result.steps, outcome: result.outcome, epsilon: eps }));
    eps = Math.max(epsMin, eps * decay);
    if ((k + 1) % every === 0 || k === count - 1) {
      const recent = episodes.slice(-Math.min(10, episodes.length));
      const avg = recent.reduce((t, e) => t + e.ret, 0) / recent.length;
      const agree = optimal ? policyAgreement(world, Q, optimal) : null;
      trace.push(freezeFrame({ kind: 'summary', Q, agent: world.start, episode: ep, step: 0, epsilon: eps, ret: result.ret,
        highlight: {},
        message: `After episode ${ep}: last sum of rewards ${fmt(result.ret)}, mean of the last ${recent.length} ${fmt(avg)}, next ε ${fmt(eps)}.`
          + (agree ? ` Greedy policy matches the optimal one in ${agree.match}/${agree.total} cells.` : '') }));
    }
  }
  if (!trace.length) {
    trace.push(freezeFrame({ kind: 'summary', Q, agent: world.start, episode: startEpisode - 1, step: 0, epsilon: eps, ret: 0, highlight: {}, message: 'No episodes were run.' }));
  }
  return { result: { Q, episodes: Object.freeze(episodes), totalSteps, epsilon: eps }, trace: Object.freeze(trace) };
}

/* ------------------------------------------------------------------ */
/* exact solution: value iteration on Q                                 */
/* ------------------------------------------------------------------ */
/** One Bellman optimality backup of Q at (s, a). */
export function backup(world, Q, s, a, gamma) {
  let v = 0;
  for (const t of transitions(world, s, a)) v += t.prob * (t.reward + (isTerminal(world, t.next) ? 0 : gamma * maxQ(Q, t.next)));
  return v;
}

/**
 * Q-value iteration: Q_{k+1}(s,a) = Σ p(s'|s,a) [ r + γ max_a' Q_k(s',a') ], terminals worth 0.
 * Converges for γ < 1. Returns Q*, V* = max_a Q*, and the set of optimal actions per state.
 */
export function valueIteration(world, gamma, { tol = 1e-10, maxIter = 20000 } = {}) {
  const g = Math.min(1, Math.max(0, gamma));
  let Q = new Array(world.cells.length * NA).fill(0);
  const states = decisionStates(world);
  let iterations = 0, residual = Infinity;
  while (iterations < maxIter && residual > tol) {
    const next = Q.slice();
    residual = 0;
    for (const s of states) {
      for (let a = 0; a < NA; a++) {
        const v = backup(world, Q, s, a, g);
        residual = Math.max(residual, Math.abs(v - Q[s * NA + a]));
        next[s * NA + a] = v;
      }
    }
    Q = next;
    iterations++;
  }
  const Qs = Object.freeze(Q);
  const V = Object.freeze(world.cells.map((_, s) => (isDecision(world, s) ? maxQ(Qs, s) : 0)));
  const policy = Object.freeze(world.cells.map((_, s) => (isDecision(world, s) ? Object.freeze(greedyActions(Qs, s, 1e-7)) : Object.freeze([]))));
  return Object.freeze({ Q: Qs, V, policy, iterations, residual, converged: residual <= tol, gamma: g });
}

/** max over (s,a) of |Q(s,a) − backup(Q)(s,a)|: 0 exactly at the optimal Q*. */
export function bellmanResidual(world, Q, gamma) {
  let m = 0;
  for (const s of decisionStates(world)) for (let a = 0; a < NA; a++) m = Math.max(m, Math.abs(Q[s * NA + a] - backup(world, Q, s, a, gamma)));
  return m;
}

/** In how many decision cells does some greedy action of Q belong to the optimal set? */
export function policyAgreement(world, Q, optimal) {
  let match = 0, total = 0;
  for (const s of decisionStates(world)) {
    total++;
    const mine = greedyActions(Q, s, 1e-12);
    if (mine.length && mine.every((a) => optimal.policy[s].includes(a))) match++;
  }
  return { match, total };
}

export function maxAbsDiff(world, A, B) {
  let m = 0;
  for (const s of decisionStates(world)) for (let a = 0; a < NA; a++) m = Math.max(m, Math.abs(A[s * NA + a] - B[s * NA + a]));
  return m;
}

/* ------------------------------------------------------------------ */
/* presets                                                              */
/* ------------------------------------------------------------------ */
export const PRESETS = Object.freeze({
  classic: Object.freeze({
    label: 'Classic 4×3 world',
    layout: Object.freeze(['...G', '.#.P', 'S...']),
    stepReward: -0.04, goalReward: 1, pitReward: -1, slip: 0,
    params: Object.freeze({ alpha: 0.5, gamma: 0.9, epsilon: 0.2 }),
  }),
  cliff: Object.freeze({
    label: 'Cliff walk',
    layout: Object.freeze(['............', '............', '............', 'SPPPPPPPPPPG']),
    stepReward: -1, goalReward: -1, pitReward: -100, slip: 0,
    params: Object.freeze({ alpha: 0.5, gamma: 0.99, epsilon: 0.1 }),
  }),
  maze: Object.freeze({
    label: 'Small maze',
    layout: Object.freeze(['S..#...', '.#.#.#.', '.#...#.', '.###.#.', '...P..G']),
    stepReward: -0.04, goalReward: 1, pitReward: -1, slip: 0,
    params: Object.freeze({ alpha: 0.5, gamma: 0.95, epsilon: 0.2 }),
  }),
  blank: Object.freeze({
    label: 'Blank 6×5 (for editing)',
    layout: Object.freeze(['......', '......', '......', '......', 'S....G']),
    stepReward: -0.04, goalReward: 1, pitReward: -1, slip: 0,
    params: Object.freeze({ alpha: 0.5, gamma: 0.9, epsilon: 0.2 }),
  }),
});

const rebuild = (world, cells) => makeWorld({
  layout: Array.from({ length: world.rows }, (_, r) => cells.slice(r * world.cols, (r + 1) * world.cols).join('')),
  stepReward: world.stepReward, goalReward: world.goalReward, pitReward: world.pitReward, slip: world.slip,
});

/** Editor: empty → wall → goal → pit → empty. The start cell cannot be cycled (move it with setStart). */
export const CYCLE = Object.freeze(['.', '#', 'G', 'P']);
export function cycleCell(world, s) {
  const cur = world.cells[s];
  if (cur === 'S') return null;
  const cells = world.cells.slice();
  cells[s] = CYCLE[(CYCLE.indexOf(cur) + 1) % CYCLE.length];
  return rebuild(world, cells);
}

/** Editor: move the start to cell s (the old start becomes empty). */
export function setStart(world, s) {
  if (s === world.start) return world;
  const cells = world.cells.slice();
  cells[world.start] = '.';
  cells[s] = 'S';
  return rebuild(world, cells);
}
