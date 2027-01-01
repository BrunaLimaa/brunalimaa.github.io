/**
 * lab.js — Q-learning lab (topic-local glue).
 * Wires the pure gridworld + Q-learning code in /cs/algos/qlearning.js to the shared
 * grid renderer (/cs/lib/viz/grid.js) and the <cs-lab> frame.
 *
 * URL state: #lab-ql=classic;a=0.5;g=0.9;e=0.2;d=0;r=-0.04;s=0[;m=...G_.W.P_S...]
 *   preset, α, γ, ε, ε-decay on/off, step reward, slip probability, and (only when the
 *   grid was edited) the layout: rows joined by "_", walls written as "W".
 *   The link restores the set-up, not the learned Q-values.
 */
import * as ql from '/cs/algos/qlearning.js';
import { GridView, layoutGrid } from '/cs/lib/viz/grid.js';

const HASH_KEY = 'lab-ql';
const SEED = 20261231;
const DECAY = 0.99;
const EPS_MIN = 0.01;
const SLIP_DEFAULT = 0.2;
const HISTORY_MAX = 5000;
const STEP_REWARDS = [0.1, 0, -0.01, -0.04, -0.1, -1];
const { fmt, fmtParam, fmtSigned, ACTIONS } = ql;
/** Compact numbers for inside the grid: fewer decimals as values grow. */
const fmtCell = (v) => fmt(v, Math.abs(v) >= 99.95 ? 0 : Math.abs(v) >= 9.995 ? 1 : 2);
const fmtCellSigned = (v) => (v > 0 ? `+${fmtCell(v)}` : fmtCell(v));

const h = (tag, props = {}, ...children) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...children);
  return e;
};
const SVG_NS = 'http://www.w3.org/2000/svg';
const s$ = (name, attrs = {}) => {
  const e = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/* ---------- hash ---------- */
const encodeLayout = (layout) => layout.map((r) => r.replaceAll('#', 'W')).join('_');
const decodeLayout = (str) => str.split('_').map((r) => r.replaceAll('W', '#'));

export function parseHash(hash) {
  const m = new RegExp(`(?:^#|&)${HASH_KEY}=([^&]*)`).exec(hash || '');
  if (!m) return null;
  const parts = Object.fromEntries(decodeURIComponent(m[1]).split(';').map((kv, i) => {
    const j = kv.indexOf('=');
    return j < 0 ? [i === 0 ? 'p' : kv, kv] : [kv.slice(0, j), kv.slice(j + 1)];
  }));
  const preset = ql.PRESETS[parts.p] ? parts.p : 'classic';
  const P = ql.PRESETS[preset];
  const n = (v, d, lo, hi) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? clamp(Number(v), lo, hi) : d);
  let layout = [...P.layout];
  if (parts.m) {
    const cand = decodeLayout(parts.m);
    if (!ql.validateLayout(cand)) layout = cand;
  }
  return {
    preset, layout,
    alpha: n(parts.a, P.params.alpha, 0, 1),
    gamma: n(parts.g, P.params.gamma, 0, ql.MAX_GAMMA),
    epsilon: n(parts.e, P.params.epsilon, 0, 1),
    decay: parts.d === '1',
    stepReward: n(parts.r, P.stepReward, -1, 0.1),
    slip: n(parts.s, P.slip, 0, 0.5),
  };
}

export async function mount(lab) {
  /* ---------- state ---------- */
  let preset = 'classic';
  let world = null;
  let optimal = null;
  let Q = null;
  let episodes = 0;
  let totalSteps = 0;
  let runs = [];
  let rng = ql.mulberry32(SEED);
  let epsStart = 0.2;
  const params = { alpha: 0.5, gamma: 0.9, epsilon: 0.2, decay: false };
  let view = 'q';
  let showOptimal = false;
  let editing = false;
  let cursor = 0;
  let lastFrame = null;
  let chainTimer = 0;

  /* ---------- renderer ---------- */
  const grid = new GridView(lab.canvas, { onCell: (s) => onCell(s) });
  lab.canvas.setAttribute('aria-label', 'Grid editor');

  /* ---------- controls ---------- */
  const mkBtn = (text, onclick, cls = '', extra = {}) => h('button', { type: 'button', class: `btn ${cls}`, text, onclick, ...extra });
  const slider = (id, label, min, max, step, onInput, describe) => {
    const input = h('input', { type: 'range', id, min: String(min), max: String(max), step: String(step) });
    const out = h('output', { for: id });
    const sync = () => { out.textContent = fmtParam(Number(input.value)); input.setAttribute('aria-valuetext', describe ? describe(Number(input.value)) : out.textContent); };
    input.addEventListener('input', () => { sync(); onInput(Number(input.value)); });
    const wrap = h('label', { class: 'ql-slider', for: id }, h('span', { text: label }), input, out);
    return { wrap, input, set(v) { input.value = String(v); sync(); } };
  };
  const check = (id, label, onChange) => {
    const input = h('input', { type: 'checkbox', id });
    input.addEventListener('change', () => onChange(input.checked));
    return { wrap: h('label', { class: 'ql-check', for: id }, input, h('span', { text: label })), input };
  };

  // run
  const bEpisode = mkBtn('Play 1 episode', () => playEpisode(), 'btn--primary');
  const runBtns = [10, 100, 1000].map((n) => mkBtn(`Run ${n}`, () => fastForward(n), '', { 'aria-label': `Run ${n} episodes quickly` }));
  const bReset = mkBtn('Reset Q', () => resetQ('Q-table reset to all zeros. The agent knows nothing again.'), 'btn--ghost');
  const chain = check('ql-chain', 'Keep going', (on) => { if (!on) clearTimeout(chainTimer); });
  const runRow = h('div', { class: 'ql-row' }, bEpisode, ...runBtns, bReset, chain.wrap);

  // learning parameters
  const sAlpha = slider('ql-alpha', 'α', 0, 1, 0.05, (v) => { params.alpha = v; writeHash(); }, (v) => `step size ${fmtParam(v)}`);
  const sGamma = slider('ql-gamma', 'γ', 0, ql.MAX_GAMMA, 0.01, (v) => { params.gamma = v; recomputeOptimal(); writeHash(); repaint(); }, (v) => `discount ${fmtParam(v)}`);
  const sEps = slider('ql-eps', 'ε', 0, 1, 0.05, (v) => { params.epsilon = v; epsStart = v; writeHash(); renderStats(); }, (v) => `exploration ${fmtParam(v)}`);
  const cDecay = check('ql-decay', `Decay ε (×${DECAY} per episode, down to ${EPS_MIN})`, (on) => { params.decay = on; writeHash(); });
  const learnGroup = h('fieldset', { class: 'ql-group' }, h('legend', { text: 'Learning' }),
    h('div', { class: 'ql-row' }, sAlpha.wrap, sGamma.wrap, sEps.wrap, cDecay.wrap));

  // world
  const rewardSel = h('select', { id: 'ql-reward', class: 'field__input' }, ...STEP_REWARDS.map((r) => h('option', { value: String(r), text: r > 0 ? `${fmtSigned(r)} (a trap: try it)` : fmt(r) })));
  rewardSel.addEventListener('change', () => { rebuildWorld({ stepReward: Number(rewardSel.value) }, `Step reward is now ${fmt(Number(rewardSel.value))}.`); });
  const cSlip = check('ql-slippery', 'Slippery', (on) => { sSlip.input.disabled = !on; rebuildWorld({ slip: on ? Number(sSlip.input.value) || SLIP_DEFAULT : 0 }, on ? slipText() : 'Moves are deterministic again.'); });
  const sSlip = slider('ql-slip', 'slip', 0.05, 0.5, 0.05, (v) => { if (cSlip.input.checked) rebuildWorld({ slip: v }, slipText()); }, (v) => `slip probability ${fmtParam(v)}`);
  const slipText = () => `Slippery: the intended move happens with probability ${fmtParam(1 - world.slip)}, each sideways move with ${fmtParam(world.slip / 2)}.`;
  const presetSel = h('select', { id: 'ql-preset', class: 'field__input' }, ...Object.entries(ql.PRESETS).map(([id, p]) => h('option', { value: id, text: p.label })));
  const worldGroup = h('fieldset', { class: 'ql-group' }, h('legend', { text: 'World' }),
    h('div', { class: 'ql-row' },
      h('div', { class: 'field field--inline' }, h('label', { for: 'ql-reward', class: 'field__label', text: 'Step reward' }), rewardSel),
      cSlip.wrap, sSlip.wrap,
      h('div', { class: 'field field--inline' }, h('label', { for: 'ql-preset', class: 'field__label', text: 'Preset' }), presetSel,
        mkBtn('Load', () => loadPreset(presetSel.value)))));

  // view + edit
  const viewSel = h('select', { id: 'ql-view', class: 'field__input' },
    h('option', { value: 'q', text: 'Q-values (4 wedges per cell)' }), h('option', { value: 'v', text: 'State values V = max Q' }));
  viewSel.addEventListener('change', () => { view = viewSel.value; repaint(); });
  const cOpt = check('ql-opt', 'Optimal policy overlay', (on) => { showOptimal = on; repaint(); });
  const bEdit = mkBtn('Edit grid', () => setEditing(!editing), '', { 'aria-pressed': 'false' });
  const bStart = mkBtn('Make start', () => { if (editing) moveStart(cursor); }, 'btn--ghost', { hidden: true });
  const editHint = h('p', { class: 'ql-edit-hint', hidden: true, id: 'ql-edit-hint' },
    'Edit mode: click or tap a cell to cycle empty → wall → goal → pit. With the grid focused: ',
    h('kbd', { text: '←' }), h('kbd', { text: '↑' }), h('kbd', { text: '→' }), h('kbd', { text: '↓' }), ' move the cursor, ',
    h('kbd', { text: 'Enter' }), ' cycle, ', h('kbd', { text: 'S' }), ' make start, ', h('kbd', { text: 'Esc' }), ' done. Editing resets Q.');
  const viewGroup = h('fieldset', { class: 'ql-group' }, h('legend', { text: 'View' }),
    h('div', { class: 'ql-row' },
      h('div', { class: 'field field--inline' }, h('label', { for: 'ql-view', class: 'field__label', text: 'Show' }), viewSel),
      cOpt.wrap, bEdit, bStart), editHint);

  const legendMax = h('span', { text: '1' });
  const legendMin = h('span', { text: '−1' });
  const legend = h('p', { class: 'ql-legend' },
    h('span', { class: 'ql-legend__ramp' }, legendMin, h('span', { class: 'ql-legend__bar', 'aria-hidden': 'true' }), legendMax),
    h('span', { class: 'ql-legend__key' }, h('span', { 'aria-hidden': 'true', text: '→' }), 'greedy action (dot: no preference yet)'),
    h('span', { class: 'ql-legend__key' }, h('span', { class: 'ql-legend__sw ql-legend__sw--from', 'aria-hidden': 'true' }), 'cell being updated'),
    h('span', { class: 'ql-legend__key' }, h('span', { class: 'ql-legend__sw ql-legend__sw--ghost', 'aria-hidden': 'true' }), 'optimal (overlay)'));

  lab.controls.append(runRow, legend, learnGroup, worldGroup, viewGroup);

  /* ---------- stats + chart ---------- */
  const statsDl = h('dl', { class: 'stats' });
  const chartSvg = s$('svg', { viewBox: '0 0 360 150', role: 'img', 'aria-labelledby': 'ql-chart-title' });
  const chartTitle = s$('title', { id: 'ql-chart-title' });
  chartSvg.append(chartTitle);
  const chartFig = h('figure', { class: 'ql-chart' }, chartSvg, h('figcaption', { text: 'Sum of rewards per episode (thin) and its moving average over 20 episodes (thick).' }));
  lab.stats.append(h('div', { class: 'ql-stats-wrap' }, statsDl, chartFig));
  setupChartHover();

  /* ---------- stage height follows the grid's aspect ---------- */
  const fitStage = () => {
    if (lab.win.classList.contains('is-fullscreen')) { lab.stage.style.height = ''; return; }
    const w = lab.stage.clientWidth || 600;
    if (!world) return;
    const lay = layoutGrid({ rows: world.rows, cols: world.cols, width: w, height: 10000, gutter: w < 420 ? 14 : 18 });
    const want = lay.size * world.rows + 24 + lay.gutter + 6;
    lab.stage.style.height = `${Math.round(clamp(want, 200, Math.min(560, innerHeight * 0.72)))}px`;
  };
  if ('ResizeObserver' in window) {
    let lastW = 0;
    new ResizeObserver(() => { const w = lab.stage.clientWidth; if (Math.abs(w - lastW) > 1) { lastW = w; fitStage(); } }).observe(lab.stage);
  }
  new MutationObserver(fitStage).observe(lab.win, { attributes: true, attributeFilter: ['class'] });

  /* ---------- world + learning ---------- */
  function recomputeOptimal() { optimal = ql.valueIteration(world, params.gamma); }

  function setWorld(w) {
    world = w;
    cursor = clamp(cursor, 0, world.cells.length - 1);
    recomputeOptimal();
    fitStage();
  }

  function clearLearning() {
    clearTimeout(chainTimer);
    Q = ql.zeroQ(world);
    episodes = 0;
    totalSteps = 0;
    runs = [];
    rng = ql.mulberry32(SEED);
    params.epsilon = epsStart;
    sEps.set(params.epsilon);
  }

  function restFrame(message) {
    return Object.freeze({ kind: 'rest', Q, agent: world.start, episode: episodes, step: 0, epsilon: params.epsilon, ret: 0, highlight: Object.freeze({ q: null }), message });
  }

  function resetQ(message) {
    clearLearning();
    lab.load([restFrame(message)], { autoplay: false });
    renderStats();
  }

  function rebuildWorld(changes, message) {
    const cfg = { layout: ql.layoutOf(world), stepReward: world.stepReward, goalReward: world.goalReward, pitReward: world.pitReward, slip: world.slip, ...changes };
    setWorld(ql.makeWorld(cfg));
    writeHash();
    lab.load([restFrame(`${message} The optimal policy was recomputed; your Q-table is kept (press Reset Q to start over).`)], { autoplay: false });
    renderStats();
  }

  function loadPreset(id, { announce = true } = {}) {
    const P = ql.PRESETS[id] || ql.PRESETS.classic;
    preset = ql.PRESETS[id] ? id : 'classic';
    presetSel.value = preset;
    Object.assign(params, P.params, { decay: false });
    epsStart = P.params.epsilon;
    applyControls({ ...P, slip: P.slip });
    setWorld(ql.makeWorld(P));
    clearLearning();
    writeHash();
    const intro = {
      classic: 'The classic 4×3 world: reach the goal (+1), avoid the pit (−1), every other move costs 0.04.',
      cliff: 'Cliff walk: every move costs 1, stepping off the cliff costs 100 and ends the episode.',
      maze: 'A small maze: the goal is ten moves away, and a pit waits at the end of the tempting bottom-left corridor.',
      blank: 'A blank room for editing: press Edit grid and build your own world.',
    }[preset];
    lab.load([restFrame(announce ? `Loaded "${P.label}". ${intro} Press Play 1 episode.` : `${intro} Press Play 1 episode to watch the agent learn.`)], { autoplay: false });
    renderStats();
  }

  function applyControls(cfg) {
    sAlpha.set(params.alpha); sGamma.set(params.gamma); sEps.set(params.epsilon);
    cDecay.input.checked = params.decay;
    if (![...rewardSel.options].some((o) => Number(o.value) === cfg.stepReward)) rewardSel.append(h('option', { value: String(cfg.stepReward), text: fmt(cfg.stepReward) }));
    rewardSel.value = [...rewardSel.options].find((o) => Number(o.value) === cfg.stepReward).value;
    cSlip.input.checked = cfg.slip > 0;
    sSlip.set(cfg.slip > 0 ? cfg.slip : SLIP_DEFAULT);
    sSlip.input.disabled = !(cfg.slip > 0);
  }

  function learnParams() {
    return { alpha: params.alpha, gamma: params.gamma, epsilon: params.epsilon, maxSteps: ql.defaultMaxSteps(world) };
  }

  function record(list) {
    for (const e of list) runs.push(e);
    if (runs.length > HISTORY_MAX) runs = runs.slice(-HISTORY_MAX);
  }

  function playEpisode() {
    if (editing) setEditing(false);
    clearTimeout(chainTimer);
    const ep = episodes + 1;
    const { result, trace } = ql.runEpisode(world, Q, learnParams(), rng, { episode: ep });
    Q = result.Q;
    episodes = ep;
    totalSteps += result.steps;
    record([{ episode: ep, ret: result.ret, steps: result.steps, outcome: result.outcome }]);
    if (params.decay) { params.epsilon = Math.max(EPS_MIN, params.epsilon * DECAY); sEps.set(params.epsilon); }
    lab.load(trace, { autoplay: true });
    renderStats();
  }

  function fastForward(n) {
    if (editing) setEditing(false);
    clearTimeout(chainTimer);
    const p = { ...learnParams(), epsilonDecay: params.decay ? DECAY : 1, epsilonMin: params.decay ? EPS_MIN : 0 };
    const { result, trace } = ql.train(world, Q, p, rng, n, { startEpisode: episodes + 1, optimal, checkpoints: 20 });
    Q = result.Q;
    episodes += n;
    totalSteps += result.totalSteps;
    record(result.episodes);
    params.epsilon = result.epsilon;
    sEps.set(params.epsilon);
    lab.load(trace, { autoplay: false });
    lab.stepper.last();
    renderStats();
  }

  /* ---------- editing ---------- */
  function setEditing(on) {
    editing = on;
    bEdit.setAttribute('aria-pressed', String(on));
    bEdit.textContent = on ? 'Done editing' : 'Edit grid';
    bStart.hidden = !on;
    editHint.hidden = !on;
    lab.canvas.classList.toggle('is-editing', on);
    if (on) {
      lab.stepper.pause();
      clearTimeout(chainTimer);
      if (lab.textView.hidden === false) lab.toggleTextView(false);
      lab.canvas.tabIndex = 0;
      lab.canvas.setAttribute('role', 'application');
      lab.canvas.setAttribute('aria-roledescription', 'grid editor');
      lab.canvas.setAttribute('aria-describedby', 'ql-edit-hint');
      lab.canvas.focus();
      announceCursor('Edit mode on.');
    } else {
      lab.canvas.removeAttribute('tabindex');
      lab.canvas.removeAttribute('role');
      lab.canvas.removeAttribute('aria-roledescription');
      lab.canvas.removeAttribute('aria-describedby');
      lab.say('Edit mode off. Press Play 1 episode to learn in the new world.');
    }
    repaint();
  }

  function describeCell(s) {
    const type = ql.CELL_NAMES[world.cells[s]];
    const extra = world.cells[s] === 'G' ? ` (reward ${fmt(world.goalReward)})` : world.cells[s] === 'P' ? ` (reward ${fmt(world.pitReward)})` : '';
    return `${ql.cellName(world, s)} ${type}${extra}`;
  }
  function announceCursor(prefix = '') { lab.say(`${prefix ? `${prefix} ` : ''}Cursor on ${describeCell(cursor)}.`); }

  function editCell(s) {
    const w = ql.cycleCell(world, s);
    if (!w) { lab.say(`${ql.cellName(world, s)} is the start. Put the cursor on another cell and press S (or Make start) to move it.`); return; }
    applyEdit(w, `${ql.cellName(world, s)} is now ${ql.CELL_NAMES[w.cells[s]] === 'empty' ? 'empty' : `a ${ql.CELL_NAMES[w.cells[s]]}`}.`);
  }
  function moveStart(s) {
    if (ql.isWall(world, s) || ql.isTerminal(world, s)) { lab.say('The start must be an empty cell.'); return; }
    applyEdit(ql.setStart(world, s), `The start is now ${ql.cellName(world, s)}.`);
  }
  function applyEdit(w, message) {
    setWorld(w);
    clearLearning();
    writeHash();
    lab.load([restFrame(`${message} Q reset, because the world changed.`)], { autoplay: false });
    renderStats();
  }

  lab.canvas.addEventListener('keydown', (e) => {
    if (!editing || e.ctrlKey || e.metaKey || e.altKey) return;
    const [r, c] = ql.rc(world, cursor);
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[e.key]) {
      e.preventDefault();
      const nr = clamp(r + moves[e.key][0], 0, world.rows - 1), nc = clamp(c + moves[e.key][1], 0, world.cols - 1);
      cursor = nr * world.cols + nc;
      announceCursor();
      repaint();
    } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); editCell(cursor); }
    else if (e.key === 's' || e.key === 'S') { e.preventDefault(); moveStart(cursor); }
    else if (e.key === 'Escape') { e.preventDefault(); setEditing(false); bEdit.focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); cursor = e.key === 'Home' ? 0 : world.cells.length - 1; announceCursor(); repaint(); }
  });

  function onCell(s) {
    if (editing) { cursor = s; editCell(s); return; }
    if (!ql.isDecision(world, s)) { lab.say(`${describeCell(s)}.`); return; }
    const q = ql.rowOf(lastFrame?.Q || Q, s);
    const best = ql.greedyActions(lastFrame?.Q || Q, s, 1e-12);
    lab.say(`${ql.cellName(world, s)}: ${ACTIONS.map((a) => `Q${a.arrow} ${fmt(q[a.id])}`).join(', ')}. Greedy: ${best.length === 4 ? 'no preference yet' : best.map((a) => ACTIONS[a].arrow).join(' ')}; optimal: ${optimal.policy[s].map((a) => ACTIONS[a].arrow).join(' ')}.`);
  }

  /* ---------- painting ---------- */
  function scale(Qv) {
    let m = 0;
    for (const s of ql.decisionStates(world)) for (let a = 0; a < 4; a++) m = Math.max(m, Math.abs(Qv[s * 4 + a]));
    return m;
  }

  function paint(frame, duration) {
    const Qv = frame.Q;
    const hl = frame.highlight || {};
    const M = scale(Qv);
    legendMin.textContent = M > 0 ? fmt(-M) : '−1';
    legendMax.textContent = M > 0 ? fmtSigned(M) : '+1';
    let mood = null;
    if (frame.kind === 'step' || frame.kind === 'end') {
      if (hl.outcome === 'G') mood = 'happy';
      else if (hl.outcome === 'P') mood = 'fallen';
      else if (frame.kind === 'step' && hl.next === hl.cell) mood = 'bump';
    }
    const agree = ql.policyAgreement(world, Qv, optimal);
    grid.render({
      rows: world.rows, cols: world.cols, cells: world.cells,
      mode: view,
      values4: (s) => (ql.isDecision(world, s) ? ql.rowOf(Qv, s) : null),
      value: (s) => (ql.isDecision(world, s) ? ql.maxQ(Qv, s) : null),
      scale: M || 1,
      arrows: (s) => (ql.isDecision(world, s) ? ql.greedyActions(Qv, s, 1e-12) : []),
      ghostArrows: (s) => (showOptimal && ql.isDecision(world, s) ? optimal.policy[s] : []),
      badge: (s) => (world.cells[s] === 'G' ? fmtCellSigned(world.goalReward) : world.cells[s] === 'P' ? fmtCellSigned(world.pitReward) : null),
      agent: editing ? null : frame.agent,
      agentMood: mood,
      marks: editing ? {} : { from: hl.cell ?? null, to: hl.next ?? null, wedge: hl.q || null },
      cursor: editing ? cursor : null,
      fmt: fmtCell,
      title: `Gridworld, ${world.rows} rows by ${world.cols} columns. Agent at ${ql.cellName(world, frame.agent)}. ${view === 'v' ? 'Cells coloured by state value.' : 'Each cell shows four action values.'} Greedy policy matches the optimal one in ${agree.match} of ${agree.total} cells. Use Text view for the numbers.`,
    }, { duration });
  }

  function repaint() { if (lastFrame) { paint(lastFrame, 0); renderText(lastFrame); } }

  lab.onFrame = (frame, info) => {
    lastFrame = frame;
    paint(frame, lab.tweenMs());
    renderText(frame);
    if (chain.input.checked && frame.kind === 'end' && info.index === info.length - 1 && lab.stepper.playing) {
      clearTimeout(chainTimer);
      chainTimer = setTimeout(() => { if (chain.input.checked && !editing) playEpisode(); }, Math.max(250, lab.stepper.delay));
    }
  };

  function renderText(frame) {
    const Qv = frame.Q;
    const parts = [h('p', { class: 'tv__intro', text: `Cells are (row, column), counted from 0 at the top left. Agent at ${ql.cellName(world, frame.agent)}. ${frame.message}` })];
    const table = h('table', { class: 'ql-table' },
      h('caption', { class: 'sr-only', text: 'Q-values per cell and action' }),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Cell' }), ...ACTIONS.map((a) => h('th', { scope: 'col', text: `Q ${a.arrow}` })),
        h('th', { scope: 'col', text: 'Greedy' }), h('th', { scope: 'col', text: 'Optimal' }))));
    const tbody = h('tbody');
    for (const s of ql.decisionStates(world)) {
      const q = ql.rowOf(Qv, s);
      const g = ql.greedyActions(Qv, s, 1e-12);
      tbody.append(h('tr', { class: s === frame.agent ? 'is-agent' : '' },
        h('th', { scope: 'row', text: `${ql.cellName(world, s)}${world.cells[s] === 'S' ? ' start' : ''}` }),
        ...q.map((v) => h('td', { text: fmt(v) })),
        h('td', { text: g.length === 4 ? 'any' : g.map((a) => ACTIONS[a].arrow).join(' ') }),
        h('td', { text: optimal.policy[s].map((a) => ACTIONS[a].arrow).join(' ') })));
    }
    table.append(tbody);
    parts.push(h('h4', { text: 'Q-table' }), table);
    const map = h('table', { class: 'ql-table ql-map' }, h('caption', { class: 'sr-only', text: 'Greedy policy map' }));
    for (let r = 0; r < world.rows; r++) {
      const tr = h('tr');
      for (let c = 0; c < world.cols; c++) {
        const s = r * world.cols + c, t = world.cells[s];
        let text, label, cls = '';
        if (t === '#') { text = '■'; label = 'wall'; cls = 'm-wall'; }
        else if (t === 'G') { text = 'G'; label = `goal ${fmt(world.goalReward)}`; cls = 'm-goal'; }
        else if (t === 'P') { text = 'P'; label = `pit ${fmt(world.pitReward)}`; cls = 'm-pit'; }
        else {
          const g = ql.greedyActions(Qv, s, 1e-12);
          text = g.length === 4 ? '·' : g.map((a) => ACTIONS[a].arrow).join('');
          label = g.length === 4 ? 'no preference' : g.map((a) => ACTIONS[a].name).join(' or ');
        }
        tr.append(h('td', { class: cls, 'aria-label': `(${r},${c}) ${label}`, text }));
      }
      map.append(tr);
    }
    parts.push(h('h4', { text: 'Greedy policy map' }), map);
    if (runs.length) {
      parts.push(h('h4', { text: 'Last 10 episodes' }),
        h('ul', {}, ...runs.slice(-10).reverse().map((e) => h('li', { text: `Episode ${e.episode}: ${e.outcome}, ${e.steps} steps, sum of rewards ${fmt(e.ret)}` }))));
    }
    lab.textView.replaceChildren(...parts);
  }

  function renderStats() {
    const stat = (label, value, note) => h('div', { class: 'stat' }, h('dt', { text: label }), h('dd', { text: value }, note ? h('span', { class: 'stat__note', text: note }) : ''));
    const agree = ql.policyAgreement(world, Q, optimal);
    const last = runs[runs.length - 1];
    statsDl.replaceChildren(
      stat('Episodes', String(episodes)),
      stat('Steps', String(totalSteps)),
      stat('Last sum of rewards', last ? fmt(last.ret) : '—', last ? last.outcome : ''),
      stat('ε now', fmtParam(params.epsilon), params.decay ? 'decaying' : 'fixed'),
      stat('Policy = optimal', `${agree.match}/${agree.total}`, 'cells'),
      stat('max |Q − Q*|', fmt(ql.maxAbsDiff(world, Q, optimal.Q))));
    drawChart();
  }

  /* ---------- learning curve ---------- */
  const CW = 360, CH = 150, PL = 44, PR = 10, PT = 10, PB = 24;
  let chartPts = null;
  function drawChart() {
    for (const n of [...chartSvg.childNodes]) if (n !== chartTitle) n.remove();
    if (!runs.length) {
      chartTitle.textContent = 'Learning curve: no episodes yet.';
      chartSvg.append(Object.assign(s$('text', { x: CW / 2, y: CH / 2, 'text-anchor': 'middle', class: 'ql-chart__empty' }), { textContent: 'No episodes yet: the curve appears as the agent learns.' }));
      chartPts = null;
      return;
    }
    const data = runs;
    const win = 20;
    const avg = [];
    let sum = 0;
    for (let i = 0; i < data.length; i++) { sum += data[i].ret; if (i >= win) sum -= data[i - win].ret; avg.push(sum / Math.min(i + 1, win)); }
    let lo = Math.min(...data.map((d) => d.ret)), hi = Math.max(...data.map((d) => d.ret));
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
    const x0 = data[0].episode, x1 = Math.max(data[data.length - 1].episode, x0 + 1);
    const X = (ep) => PL + ((ep - x0) / (x1 - x0)) * (CW - PL - PR);
    const Y = (v) => PT + (1 - (v - lo) / (hi - lo)) * (CH - PT - PB);
    const g = s$('g');
    for (const v of [lo + pad, hi - pad]) {
      g.append(s$('line', { class: 'ql-chart__grid', x1: PL, x2: CW - PR, y1: Y(v), y2: Y(v) }));
      g.append(Object.assign(s$('text', { class: 'ql-chart__axis', x: PL - 5, y: Y(v), dy: '0.35em', 'text-anchor': 'end' }), { textContent: fmt(v, Math.abs(v) >= 10 ? 0 : 2) }));
    }
    if (lo < 0 && hi > 0) g.append(s$('line', { class: 'ql-chart__zero', x1: PL, x2: CW - PR, y1: Y(0), y2: Y(0) }));
    g.append(Object.assign(s$('text', { class: 'ql-chart__axis', x: PL, y: CH - 6 }), { textContent: `ep ${x0}` }));
    g.append(Object.assign(s$('text', { class: 'ql-chart__axis', x: CW - PR, y: CH - 6, 'text-anchor': 'end' }), { textContent: `ep ${data[data.length - 1].episode}` }));
    // downsample the raw line to ≤ 300 points (bucket means) so 5000 episodes stay cheap
    const stride = Math.max(1, Math.ceil(data.length / 300));
    let raw = '';
    for (let i = 0; i < data.length; i += stride) {
      const bucket = data.slice(i, i + stride);
      const m = bucket.reduce((t, d) => t + d.ret, 0) / bucket.length;
      raw += `${raw ? 'L' : 'M'}${X(bucket[Math.floor(bucket.length / 2)].episode).toFixed(1)} ${Y(m).toFixed(1)}`;
    }
    let av = '';
    for (let i = 0; i < data.length; i += stride) av += `${av ? 'L' : 'M'}${X(data[i].episode).toFixed(1)} ${Y(avg[i]).toFixed(1)}`;
    const li = data.length - 1;
    av += `L${X(data[li].episode).toFixed(1)} ${Y(avg[li]).toFixed(1)}`;
    g.append(s$('path', { class: 'ql-chart__raw', d: raw }), s$('path', { class: 'ql-chart__avg', d: av }));
    const hover = s$('g', { class: 'ql-chart__hover', visibility: 'hidden' });
    hover.append(s$('line', { y1: PT, y2: CH - PB }), s$('circle', { r: 4 }), s$('text', { class: 'ql-chart__tip', y: PT + 8 }));
    g.append(hover);
    chartSvg.append(g);
    chartPts = { data, avg, X, Y, hover };
    chartTitle.textContent = `Learning curve over ${data.length} episode${data.length === 1 ? '' : 's'}: latest sum of rewards ${fmt(data[li].ret)}, 20-episode average ${fmt(avg[li])}.`;
  }

  function setupChartHover() {
    const move = (e) => {
      if (!chartPts) return;
      const r = chartSvg.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * CW;
      const { data, avg, X, Y, hover } = chartPts;
      let best = 0, bd = Infinity;
      // nearest episode by x (binary-ish scan is fine at ≤ 5000)
      for (let i = 0; i < data.length; i++) { const d = Math.abs(X(data[i].episode) - x); if (d < bd) { bd = d; best = i; } }
      const px = X(data[best].episode);
      hover.setAttribute('visibility', 'visible');
      const [line, dot, tip] = hover.children;
      line.setAttribute('x1', px); line.setAttribute('x2', px);
      dot.setAttribute('cx', px); dot.setAttribute('cy', Y(avg[best]));
      tip.textContent = `ep ${data[best].episode}: ${fmt(data[best].ret)} (avg ${fmt(avg[best])})`;
      const right = px > CW / 2;
      tip.setAttribute('x', right ? px - 6 : px + 6);
      tip.setAttribute('text-anchor', right ? 'end' : 'start');
    };
    chartSvg.addEventListener('pointermove', move);
    chartSvg.addEventListener('pointerdown', move);
    chartSvg.addEventListener('pointerleave', () => chartPts?.hover.setAttribute('visibility', 'hidden'));
  }

  /* ---------- hash state ---------- */
  function hashValue() {
    const P = ql.PRESETS[preset];
    const lay = ql.layoutOf(world);
    const edited = lay.join('') !== P.layout.join('');
    const parts = [preset, `a=${fmtParam(params.alpha)}`, `g=${fmtParam(params.gamma)}`, `e=${fmtParam(epsStart)}`, `d=${params.decay ? 1 : 0}`,
      `r=${fmtParam(world.stepReward)}`, `s=${fmtParam(world.slip)}`];
    if (edited) parts.push(`m=${encodeLayout(lay)}`);
    return `#${HASH_KEY}=${parts.join(';')}`;
  }
  function writeHash() {
    const value = hashValue();
    if (location.hash !== value) window.history.replaceState(null, '', `${location.pathname}${location.search}${value}`);
  }

  function applyState(st, message) {
    preset = st.preset;
    presetSel.value = preset;
    const P = ql.PRESETS[preset];
    Object.assign(params, { alpha: st.alpha, gamma: st.gamma, epsilon: st.epsilon, decay: st.decay });
    epsStart = st.epsilon;
    const cfg = { layout: st.layout, stepReward: st.stepReward, goalReward: P.goalReward, pitReward: P.pitReward, slip: st.slip };
    applyControls(cfg);
    setWorld(ql.makeWorld(cfg));
    clearLearning();
    writeHash();
    lab.load([restFrame(message)], { autoplay: false });
    renderStats();
  }

  window.addEventListener('hashchange', () => {
    const st = parseHash(location.hash);
    if (st && location.hash !== hashValue()) applyState(st, 'Loaded the set-up from the link. Q starts from zero.');
  });

  /* ---------- start ---------- */
  const fromHash = parseHash(location.hash);
  if (fromHash) applyState(fromHash, 'Loaded the set-up from the link (the link stores the world and parameters, not the learned Q-values). Press Play 1 episode.');
  else loadPreset('classic', { announce: false });

  // test hook
  lab.ql = {
    get Q() { return Q; }, get world() { return world; }, get episodes() { return episodes; }, get optimal() { return optimal; },
    get params() { return { ...params }; }, playEpisode, fastForward, loadPreset, setEditing,
  };
}
