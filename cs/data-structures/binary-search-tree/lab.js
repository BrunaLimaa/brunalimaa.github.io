/**
 * lab.js — Binary search tree lab (topic-local glue).
 * Wires the pure algorithms in /cs/algos/bst.js to the shared tree renderer and
 * the <cs-lab> frame. Loaded by <cs-lab src="…/lab.js"> through a dynamic import.
 *
 * URL state: #lab-bst=50,30,70 — keys in PRE-order, so re-inserting them in that
 * order rebuilds exactly the same shape.
 */
import * as bst from '/cs/algos/bst.js';
import { TreeView } from '/cs/lib/viz/tree.js';

const HASH_KEY = 'lab-bst';
const MAX_NODES = 40;
const PRESETS = {
  balanced: { label: 'Balanced (7 keys)', keys: [50, 30, 70, 20, 40, 60, 80] },
  sorted: { label: 'Sorted insert order (degenerate)', keys: [10, 20, 30, 40, 50, 60, 70] },
  'delete-demo': { label: 'Delete practice (all 3 cases)', keys: [50, 30, 70, 20, 40, 60, 80, 35, 65] },
  zigzag: { label: 'Zig-zag (also degenerate)', keys: [10, 70, 20, 60, 30, 50, 40] },
};
const ROLE_WORDS = { current: 'current', found: 'found', new: 'new', delete: 'to delete', successor: 'successor', moved: 'moved', visited: 'visited', missing: 'last checked' };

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

export function parseHash(hash) {
  const m = new RegExp(`(?:^#|&)${HASH_KEY}=([0-9,]*)`).exec(hash || '');
  if (!m) return null;
  const keys = m[1].split(',').filter(Boolean).map(Number).filter(bst.isValidKey);
  return keys.slice(0, MAX_NODES);
}

export async function mount(lab) {
  let tree = null;
  let selected = null;
  let lastFrame = null;
  let rng = Math.random;

  /* ---------- renderer ---------- */
  const view = new TreeView(lab.canvas, {
    onSelect: (key) => select(key),
    ariaLabel: (lay, frame) => (lay.nodes.size
      ? `Binary search tree with ${lay.nodes.size} node${lay.nodes.size === 1 ? '' : 's'}, root ${frame.tree.key}, height ${bst.height(frame.tree)}. Use Text view for the full structure.`
      : 'Empty binary search tree'),
  });

  /* ---------- controls ---------- */
  const input = h('input', { id: 'bst-key', class: 'field__input', type: 'number', inputmode: 'numeric', min: String(bst.MIN_KEY), max: String(bst.MAX_KEY), step: '1', placeholder: 'e.g. 42', 'aria-describedby': 'bst-key-help' });
  const opBtn = (op, text, cls = '') => h('button', { type: 'submit', class: `btn ${cls}`, value: op, text });
  const form = h('form', { class: 'lab-form', 'aria-label': 'Tree operations', novalidate: true },
    h('div', { class: 'field' },
      h('label', { for: 'bst-key', class: 'field__label', text: 'Key' }),
      input,
      h('span', { id: 'bst-key-help', class: 'sr-only', text: `Whole number from ${bst.MIN_KEY} to ${bst.MAX_KEY}. Tip: click or tap a node to fill it in.` })),
    h('div', { class: 'btn-row' },
      opBtn('insert', 'Insert', 'btn--primary'),
      opBtn('remove', 'Delete', 'btn--danger'),
      opBtn('search', 'Search')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const op = e.submitter?.value || 'insert';
    const raw = input.value.trim();
    const key = Number(raw);
    if (raw === '' || !bst.isValidKey(key)) {
      lab.say(`Enter a whole number from ${bst.MIN_KEY} to ${bst.MAX_KEY} first${op === 'remove' ? ', or click a node to pick it' : ''}.`);
      input.focus();
      return;
    }
    run(op, key);
    if (op === 'insert') { input.value = ''; selected = null; syncSelected(); }
  });

  const presetSel = h('select', { id: 'bst-preset', class: 'field__input' },
    ...Object.entries(PRESETS).map(([id, p]) => h('option', { value: id, text: p.label })),
    h('option', { value: 'empty', text: 'Empty tree' }));
  const row2 = h('div', { class: 'lab-form lab-form--secondary' },
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn', text: 'Random insert', onclick: randomInsert }),
      h('button', { type: 'button', class: 'btn', text: 'In-order walk', onclick: () => run('inorder') })),
    h('div', { class: 'field field--inline' },
      h('label', { for: 'bst-preset', class: 'field__label', text: 'Preset' }),
      presetSel,
      h('button', { type: 'button', class: 'btn', text: 'Load', onclick: () => loadPreset(presetSel.value) })),
    h('button', { type: 'button', class: 'btn btn--ghost', text: 'Reset', onclick: () => { presetSel.value = 'balanced'; loadPreset('balanced'); } }));

  const selChip = h('p', { class: 'lab-selected', hidden: true });
  lab.controls.append(form, row2, selChip);

  /* ---------- operations ---------- */
  function run(op, key) {
    if (op === 'insert' && bst.size(tree) >= MAX_NODES && !bst.find(tree, key)) {
      lab.say(`This lab holds up to ${MAX_NODES} keys. Delete some, or Reset.`);
      return;
    }
    const { result, trace } = bst.OPS[op](tree, key);
    tree = result.tree;
    if (op === 'remove' && result.deleted && selected === key) { selected = null; syncSelected(); }
    writeHash();
    lab.load(trace, { autoplay: true });
  }

  function randomInsert() {
    if (bst.size(tree) >= MAX_NODES) { lab.say(`This lab holds up to ${MAX_NODES} keys.`); return; }
    let k;
    do k = 1 + Math.floor(rng() * 99); while (bst.find(tree, k));
    run('insert', k);
  }

  function loadPreset(id) {
    const keys = id === 'empty' ? [] : PRESETS[id].keys;
    setTree(bst.fromKeys(keys), id === 'empty' ? 'Empty tree. Insert a key to plant the root.' : `Loaded "${PRESETS[id].label}": keys inserted in the order ${keys.join(', ')}.`);
  }

  function setTree(t, message) {
    tree = t;
    selected = null;
    syncSelected();
    writeHash();
    lab.load([{ tree, highlight: { nodes: {}, edges: [], path: [] }, message }], { autoplay: false });
  }

  function select(key) {
    selected = selected === key ? null : key;
    input.value = selected ?? '';
    syncSelected();
    if (lastFrame) paint(lastFrame, 0);
  }

  function syncSelected() {
    selChip.hidden = selected === null;
    selChip.replaceChildren();
    if (selected !== null) {
      selChip.append(`Selected node: `, h('strong', { text: String(selected) }), ' — press Delete or Search, or ',
        h('button', { type: 'button', class: 'linklike', text: 'clear selection', onclick: () => { select(selected); } }), '.');
    }
  }

  /* ---------- hash state ---------- */
  function writeHash() {
    const value = `#${HASH_KEY}=${bst.preorderKeys(tree).join(',')}`;
    if (location.hash !== value) history.replaceState(null, '', `${location.pathname}${location.search}${value}`);
  }
  window.addEventListener('hashchange', () => {
    const keys = parseHash(location.hash);
    if (keys && keys.join(',') !== bst.preorderKeys(tree).join(',')) setTree(bst.fromKeys(keys), `Loaded the tree from the link: ${keys.length} key${keys.length === 1 ? '' : 's'}.`);
  });

  /* ---------- frame painting ---------- */
  function paint(frame, duration) {
    const nodes = { ...frame.highlight.nodes };
    if (selected !== null && bst.find(frame.tree, selected) && !nodes[selected]) nodes[selected] = 'selected';
    view.render({ ...frame, highlight: { ...frame.highlight, nodes } }, { duration });
    renderText(frame);
    renderStats(frame.tree);
  }

  lab.onFrame = (frame) => {
    lastFrame = frame;
    paint(frame, lab.tweenMs());
  };

  function renderText(frame) {
    const roles = frame.highlight.nodes;
    const describe = (k) => {
      const r = roles[k];
      return r ? ` (${ROLE_WORDS[r] || r})` : '';
    };
    const item = (n, side) => {
      const li = h('li', {}, h('span', { class: 'tv__side', text: side }), h('span', { class: `tv__key${roles[n.key] ? ` tv__key--${roles[n.key]}` : ''}`, text: String(n.key) }), describe(n.key));
      if (n.left || n.right) {
        const ul = h('ul');
        ul.append(n.left ? item(n.left, 'L') : h('li', { class: 'tv__empty' }, h('span', { class: 'tv__side', text: 'L' }), 'empty'));
        ul.append(n.right ? item(n.right, 'R') : h('li', { class: 'tv__empty' }, h('span', { class: 'tv__side', text: 'R' }), 'empty'));
        li.append(ul);
      }
      return li;
    };
    const parts = [h('p', { class: 'tv__intro', text: 'Structure as a nested list: each node shows its left (L) and right (R) child.' })];
    if (frame.tree) parts.push(h('ul', { class: 'tv' }, item(frame.tree, 'root')));
    else parts.push(h('p', { text: 'The tree is empty.' }));
    if (frame.floating?.length) parts.push(h('p', { text: `Lifted out, waiting to be placed: ${frame.floating.map((f) => f.key).join(', ')}.` }));
    const keys = bst.inorderKeys(frame.tree);
    parts.push(h('p', { class: 'tv__inorder' }, 'In-order (sorted): ', h('span', { class: 'mono', text: keys.length ? keys.join(', ') : '—' })));
    lab.textView.replaceChildren(...parts);
  }

  function renderStats(t) {
    const n = bst.size(t);
    const ht = bst.height(t);
    const best = n ? Math.floor(Math.log2(n)) : null;
    const stat = (label, value, note) => h('div', { class: 'stat' }, h('dt', { text: label }), h('dd', { text: value }, note ? h('span', { class: 'stat__note', text: note }) : ''));
    const shape = !n ? '' : ht === best ? 'as short as possible' : ht === n - 1 && n > 2 ? 'a chain: worst case' : `${ht - best} above the minimum`;
    lab.stats.replaceChildren(h('dl', { class: 'stats' },
      stat('Size n', String(n)),
      stat('Height h', n ? String(ht) : '—', shape),
      stat('Min possible ⌊log₂ n⌋', best === null ? '—' : String(best))));
  }

  /* ---------- start ---------- */
  const fromHash = parseHash(location.hash);
  if (fromHash) setTree(bst.fromKeys(fromHash), `Loaded the tree from the link: ${fromHash.length} key${fromHash.length === 1 ? '' : 's'}. Try Insert, Delete or Search.`);
  else setTree(bst.fromKeys(PRESETS.balanced.keys), 'Ready. Type a key and press Insert, Delete or Search, or click a node to select it.');

  // test hook: deterministic random inserts
  lab.bst = { get tree() { return tree; }, seed(fn) { rng = fn; }, run };
}
