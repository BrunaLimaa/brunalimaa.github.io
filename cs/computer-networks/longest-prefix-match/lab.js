/**
 * lab.js — Longest-prefix-match lab (topic-local glue).
 * Wires the pure code in /cs/algos/lpm.js (parsing, binary trie, lookups with traces) to the
 * shared tree renderer and the <cs-lab> frame, plus a forwarding-table panel and a 32-bit strip.
 *
 * URL state: #lab-lpm=0.0.0.0/0@eth0,10.0.0.0/8@eth2;10.1.7.42[;scan][;bits]
 *   routes in table order ("prefix@next-hop", comma-separated), the destination address,
 *   and optional flags: "scan" = linear-scan method, "bits" = draw every trie node.
 */
import * as lpm from '/cs/algos/lpm.js';
import { TreeView, layoutTree } from '/cs/lib/viz/tree.js';

const HASH_KEY = 'lab-lpm';
const MAX_ROUTES = 24;
const DEFAULT_PRESET = 'isp';
const HOPS = ['eth0', 'eth1', 'eth2', 'eth3', 'wan', 'lan', 'vpn', 'local'];
const ROLE_WORDS = { current: 'current', best: 'best so far', found: 'chosen', missing: 'child missing: stop', new: 'new', delete: 'to delete', visited: 'visited' };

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
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const plural = (n, w, pl = `${w}s`) => `${n} ${n === 1 ? w : pl}`;
const shortHop = (s) => (s.length > 5 ? `${s.slice(0, 4)}…` : s);

/* ---------- hash ---------- */
export function parseHash(hash) {
  const m = new RegExp(`(?:^#|&)${HASH_KEY}=([^&]*)`).exec(hash || '');
  if (!m) return null;
  let raw;
  try { raw = decodeURIComponent(m[1]); } catch { return null; }
  const [routePart = '', addrPart = '', ...flags] = raw.split(';');
  const text = routePart.split(',').filter(Boolean).map((r) => r.replace('@', ' ')).join('\n');
  const { routes } = lpm.parseTable(text, { max: MAX_ROUTES });
  let address = null;
  try { address = lpm.parseIPv4(addrPart); } catch { /* keep null */ }
  return { routes, address, scan: flags.includes('scan'), bits: flags.includes('bits') };
}

export function encodeHash({ routes, address, scan, bits }) {
  const parts = [routes.map((r) => `${lpm.formatPrefix(r.prefix)}@${r.nextHop}`).join(','), address === null ? '' : lpm.formatIPv4(address)];
  if (scan) parts.push('scan');
  if (bits) parts.push('bits');
  return `#${HASH_KEY}=${parts.join(';')}`;
}

export async function mount(lab) {
  /* ---------- state ---------- */
  let table = Object.freeze([]);
  let trie = lpm.emptyTrie();
  let address = null;          // last valid destination
  let method = 'trie';         // 'trie' | 'scan'
  let unibit = false;          // draw every node (true) or compress empty chains (false)
  let samples = [];
  let lastLookup = null;       // { addr, route, visits, comparisons }
  let currentTrace = null;
  let lastFrame = null;
  let rng = Math.random;
  const displayCache = new WeakMap();

  /* ---------- stage: trie + 32-bit strip ---------- */
  lab.canvas.classList.add('lpm-canvas');
  // focusable so keyboard users can scroll a large drawing (the lab's shortcuts still work here)
  const treeHost = h('div', { class: 'lpm-trie', tabindex: '0', role: 'region', 'aria-label': 'Trie drawing (scrollable)' });
  const strip = h('div', { class: 'lpm-strip', 'aria-hidden': 'true' });
  lab.canvas.append(treeHost, strip);

  const sizes = () => (unibit
    ? { normal: { r: 15, unit: 124, level: 54, pad: 64 }, compact: { r: 14, unit: 104, level: 52, pad: 62 } }
    : { normal: { r: 18, unit: 124, level: 78, pad: 64 }, compact: { r: 16, unit: 104, level: 70, pad: 62 } });

  const view = new TreeView(treeHost, {
    accessors: { key: (n) => n.key, left: (n) => n.left, right: (n) => n.right, label: (n) => (n.route ? shortHop(n.route.nextHop) : '') },
    sizes: sizes(),
    layout: { singleChildOffset: 0 },
    edgeLabelAt: 0.62,
    minScale: 0.72,
    nodeClass: (n) => `${n.route ? 'is-route' : 'is-branch'}${n.bits === '' ? ' is-root' : ''}`,
    nodeRadius: (n, r) => (n.route ? r : n.bits === '' ? 7 : unibit ? 4.5 : 6),
    sublabel: (n) => (n.route ? lpm.formatPrefix(n.route.prefix) : n.bits === '' ? 'root' : ''),
    nodeTitle: (n) => (n.route ? `${lpm.formatRoute(n.route)}` : `${lpm.nodeName(n)}: no route stored here`),
    edgeLabel: (child, parent, { progress }) => {
      const b = child.edgeBits;
      if (b.length === 1) return b;
      if (progress) {
        return b.length <= 8
          ? [{ text: b.slice(0, progress.read), cls: 'is-read' }, { text: b.slice(progress.read) }]
          : `${progress.read}/${b.length} bits`;
      }
      return b.length <= 8 ? b : `${b.length} bits`;
    },
    ariaLabel: (lay) => `Binary trie of the forwarding table: ${plural(table.length, 'route')}, ${plural(lpm.countNodes(trie), 'node')} in memory${unibit ? '' : `, ${lay.nodes.size} drawn (empty one-child chains drawn as single edges)`}. Use Text view for the full structure.`,
  });

  /* ---------- controls ---------- */
  const mkBtn = (text, onclick, cls = '', extra = {}) => h('button', { type: 'button', class: `btn ${cls}`, text, onclick, ...extra });

  // packet
  const addrInput = h('input', { id: 'lpm-addr', class: 'field__input lpm-input', type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', placeholder: 'e.g. 203.0.113.9', 'aria-describedby': 'lpm-addr-help' });
  const methodTrie = h('input', { type: 'radio', name: 'lpm-method', id: 'lpm-m-trie', value: 'trie', checked: true });
  const methodScan = h('input', { type: 'radio', name: 'lpm-method', id: 'lpm-m-scan', value: 'scan' });
  for (const r of [methodTrie, methodScan]) r.addEventListener('change', () => { if (r.checked) { method = r.value; writeHash(); } });
  const sampleRow = h('p', { class: 'lpm-samples' });
  const packetForm = h('form', { class: 'lab-form', 'aria-label': 'Look up a destination address', novalidate: true },
    h('div', { class: 'field' },
      h('label', { for: 'lpm-addr', class: 'field__label', text: 'Destination address' }),
      addrInput,
      h('span', { id: 'lpm-addr-help', class: 'sr-only', text: 'Four numbers from 0 to 255 separated by dots, without leading zeros.' })),
    h('div', { class: 'btn-row' },
      h('button', { type: 'submit', class: 'btn btn--primary', text: 'Look up' }),
      mkBtn('Random packet', () => randomPacket())),
    h('fieldset', { class: 'lpm-method' }, h('legend', { class: 'field__label', text: 'Method' }),
      h('label', { class: 'lab-check', for: 'lpm-m-trie' }, methodTrie, h('span', { text: 'Binary trie' })),
      h('label', { class: 'lab-check', for: 'lpm-m-scan' }, methodScan, h('span', { text: 'Linear scan' }))));
  packetForm.addEventListener('submit', (e) => { e.preventDefault(); lookUp(); });

  const result = h('div', { class: 'lpm-result' });
  const packetGroup = h('fieldset', { class: 'lab-group' }, h('legend', { text: 'Packet' }), packetForm, sampleRow, result);

  // forwarding table
  const tbody = h('tbody');
  const tableEl = h('table', { class: 'lpm-table' },
    h('caption', { class: 'sr-only', text: 'Forwarding table, in the order routes were added' }),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col', class: 'lpm-table__n', text: '#' }), h('th', { scope: 'col', text: 'Prefix' }), h('th', { scope: 'col', text: 'Next hop' }), h('th', { scope: 'col' }, h('span', { class: 'sr-only', text: 'Actions' })))),
    tbody);
  const prefixInput = h('input', { id: 'lpm-prefix', class: 'field__input lpm-input', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'e.g. 10.1.0.0/16' });
  const hopInput = h('input', { id: 'lpm-hop', class: 'field__input lpm-input lpm-input--hop', type: 'text', autocomplete: 'off', spellcheck: 'false', list: 'lpm-hops', placeholder: 'eth1', maxlength: String(lpm.MAX_NEXT_HOP) });
  const hopList = h('datalist', { id: 'lpm-hops' });
  const formError = h('p', { class: 'lpm-error', hidden: true });
  const routeForm = h('form', { class: 'lab-form', 'aria-label': 'Add a route', novalidate: true },
    h('div', { class: 'field' }, h('label', { for: 'lpm-prefix', class: 'field__label', text: 'Prefix' }), prefixInput),
    h('div', { class: 'field' }, h('label', { for: 'lpm-hop', class: 'field__label', text: 'Next hop' }), hopInput, hopList),
    h('button', { type: 'submit', class: 'btn btn--primary', text: 'Add route' }));
  routeForm.addEventListener('submit', (e) => { e.preventDefault(); addRoute(); });

  const presetSel = h('select', { id: 'lpm-preset', class: 'field__input' },
    ...Object.entries(lpm.PRESETS).map(([id, p]) => h('option', { value: id, text: p.label })),
    h('option', { value: 'empty', text: 'Empty table' }));
  const presetRow = h('div', { class: 'lab-form lab-form--secondary' },
    h('div', { class: 'field field--inline lpm-preset' },
      h('label', { for: 'lpm-preset', class: 'field__label', text: 'Preset' }), presetSel,
      mkBtn('Load', () => loadPreset(presetSel.value))));

  const textArea = h('textarea', { id: 'lpm-text', class: 'field__input lpm-textarea', rows: '7', spellcheck: 'false', 'aria-describedby': 'lpm-text-help' });
  const textErrors = h('ul', { class: 'lpm-error-list', hidden: true });
  const textBox = h('details', { class: 'lpm-io' },
    h('summary', { text: 'Import / export as text' }),
    h('p', { id: 'lpm-text-help', class: 'lpm-io__help', text: `One route per line: “prefix next-hop”, e.g. “10.0.0.0/8 eth1”. Lines starting with # are ignored; a prefix given twice keeps the later next hop. At most ${MAX_ROUTES} routes.` }),
    h('label', { for: 'lpm-text', class: 'sr-only', text: 'Forwarding table as text' }),
    textArea, textErrors,
    h('div', { class: 'btn-row' }, mkBtn('Apply text', () => importText(), 'btn--primary'), mkBtn('Copy table into the box', () => { textArea.value = lpm.formatTable(table); textErrors.hidden = true; })));
  textBox.addEventListener('toggle', () => { if (textBox.open && !textArea.value) textArea.value = lpm.formatTable(table); });

  const tableGroup = h('fieldset', { class: 'lab-group' }, h('legend', { text: 'Forwarding table' }),
    h('div', { class: 'table-wrap lpm-table-wrap' }, tableEl), routeForm, formError, presetRow, textBox);

  // view
  const unibitBox = h('input', { type: 'checkbox', id: 'lpm-unibit' });
  unibitBox.addEventListener('change', () => { unibit = unibitBox.checked; view.sizes = sizes(); writeHash(); repaint(0); fitStage(); });
  const legend = h('p', { class: 'lpm-legend' },
    h('span', { class: 'lpm-legend__key' }, h('span', { class: 'lpm-sw lpm-sw--route', 'aria-hidden': 'true' }), 'route (next hop inside, prefix below)'),
    h('span', { class: 'lpm-legend__key' }, h('span', { class: 'lpm-sw lpm-sw--branch', 'aria-hidden': 'true' }), 'empty node (no route)'),
    h('span', { class: 'lpm-legend__key' }, h('span', { class: 'lpm-sw lpm-sw--current', 'aria-hidden': 'true' }), 'current'),
    h('span', { class: 'lpm-legend__key' }, h('span', { class: 'lpm-sw lpm-sw--best', 'aria-hidden': 'true' }), 'best match so far'),
    h('span', { class: 'lpm-legend__key' }, h('span', { 'aria-hidden': 'true', class: 'mono', text: '0 / 1' }), 'bit on each edge: 0 goes left, 1 right'));
  const viewGroup = h('fieldset', { class: 'lab-group' }, h('legend', { text: 'View' }),
    h('div', { class: 'lab-row' },
      h('label', { class: 'lab-check', for: 'lpm-unibit' }, unibitBox, h('span', { text: 'Draw every node (one bit per level)' }))),
    legend);

  lab.controls.append(packetGroup, tableGroup, viewGroup);

  /* ---------- stage height follows the drawing ---------- */
  function fitStage() {
    if (lab.win.classList.contains('is-fullscreen')) { lab.stage.style.height = ''; return; }
    const m = view.metrics();
    const lay = layoutTree(displayOf(trie), { key: (n) => n.key, left: (n) => n.left, right: (n) => n.right }, { singleChildOffset: 0 });
    const want = Math.max(0, lay.depth) * m.level + m.pad * 2 + 24 + strip.offsetHeight;
    lab.stage.style.height = `${Math.round(clamp(want, 300, Math.min(unibit ? 620 : 600, innerHeight * 0.8)))}px`;
  }
  if ('ResizeObserver' in window) {
    let lastW = 0;
    new ResizeObserver(() => { const w = lab.stage.clientWidth; if (Math.abs(w - lastW) > 1) { lastW = w; fitStage(); } }).observe(lab.stage);
  }
  new MutationObserver(fitStage).observe(lab.win, { attributes: true, attributeFilter: ['class'] });

  /* ---------- helpers ---------- */
  function displayOf(t) {
    let byMode = displayCache.get(t);
    if (!byMode) { byMode = {}; displayCache.set(t, byMode); }
    const k = unibit ? 'u' : 'c';
    return byMode[k] || (byMode[k] = lpm.displayTree(t, { compress: !unibit }));
  }

  function showError(el, message, suggestion, apply) {
    el.replaceChildren(message);
    if (suggestion) {
      el.append(' ', h('button', { type: 'button', class: 'linklike', text: `Use ${suggestion}`, onclick: () => { apply(suggestion); el.hidden = true; } }));
    }
    el.hidden = false;
    lab.say(message);
  }

  function restFrame(message) {
    return Object.freeze({
      trie,
      highlight: Object.freeze({ nodes: Object.freeze({}), edges: Object.freeze([]), path: Object.freeze([]), best: null }),
      probe: address === null ? undefined : Object.freeze({ addr: address, bit: null, read: 0, best: null }),
      message,
    });
  }

  function setTable(routes, message, { addr } = {}) {
    table = Object.freeze([...routes]);
    trie = lpm.fromTable(table);
    if (addr !== undefined) { address = addr; addrInput.value = addr === null ? '' : lpm.formatIPv4(addr); }
    lastLookup = null;
    currentTrace = null;
    writeHash();
    syncHops();
    renderResult(null);
    lab.load([restFrame(message)], { autoplay: false });
    fitStage();
  }

  function syncHops() {
    const hops = [...new Set([...table.map((r) => r.nextHop), ...HOPS])];
    hopList.replaceChildren(...hops.map((v) => h('option', { value: v })));
  }

  function renderSamples() {
    sampleRow.replaceChildren();
    if (!samples.length) { sampleRow.hidden = true; return; }
    sampleRow.hidden = false;
    sampleRow.append(h('span', { class: 'lpm-samples__label', text: 'Try:' }), ...samples.map((s) => h('button', { type: 'button', class: 'chip', text: s, onclick: () => { addrInput.value = s; lookUp(); } })));
  }

  /* ---------- operations ---------- */
  function lookUp() {
    let addr;
    try { addr = lpm.parseIPv4(addrInput.value); } catch (err) {
      if (!(err instanceof lpm.LpmError)) throw err;
      lab.say(err.message);
      addrInput.focus();
      return;
    }
    address = addr;
    addrInput.value = lpm.formatIPv4(addr);
    const walk = lpm.lookup(trie, addr);
    const scan = lpm.linearLookup(table, addr, { trie });
    lastLookup = { addr, route: walk.result.route, visits: walk.result.visits, bits: walk.result.bitsRead, comparisons: scan.result.comparisons, firstMatch: scan.result.firstMatch, method };
    writeHash();
    currentTrace = method === 'trie' ? walk.trace : scan.trace;
    renderResult('pending');
    lab.load(currentTrace, { autoplay: true });
    renderStats();
  }

  function randomAddress(prefix) {
    const r32 = (Math.floor(rng() * 0x10000) * 0x10000 + Math.floor(rng() * 0x10000)) >>> 0;
    if (!prefix) return r32;
    return (prefix.addr | (r32 & ~lpm.maskOf(prefix.len))) >>> 0;
  }

  function randomPacket() {
    // Mostly aim inside a route (more interesting), sometimes anywhere at all.
    const inside = table.length && rng() < 0.75 ? table[Math.floor(rng() * table.length)].prefix : null;
    addrInput.value = lpm.formatIPv4(randomAddress(inside));
    lookUp();
  }

  function sendInto(route) {
    addrInput.value = lpm.formatIPv4(randomAddress(route.prefix));
    lookUp();
  }

  function addRoute() {
    formError.hidden = true;
    let prefix, hop;
    try {
      prefix = lpm.parsePrefix(prefixInput.value);
      hop = lpm.parseNextHop(hopInput.value);
    } catch (err) {
      if (!(err instanceof lpm.LpmError)) throw err;
      showError(formError, err.message, err.suggestion, (s) => { prefixInput.value = s; prefixInput.focus(); });
      return;
    }
    const exists = table.some((r) => lpm.prefixEquals(r.prefix, prefix));
    if (!exists && table.length >= MAX_ROUTES) { showError(formError, `This lab holds up to ${MAX_ROUTES} routes. Delete some first.`); return; }
    const { result, trace } = lpm.insert(trie, prefix, hop);
    trie = result.trie;
    table = lpm.tableInsert(table, Object.freeze({ prefix, nextHop: hop }));
    prefixInput.value = '';
    afterEdit(trace);
  }

  function deleteRoute(route) {
    const { result, trace } = lpm.remove(trie, route.prefix);
    trie = result.trie;
    table = lpm.tableRemove(table, route.prefix);
    afterEdit(trace);
  }

  function afterEdit(trace) {
    lastLookup = null;
    syncHops();
    writeHash();
    currentTrace = trace;
    renderResult(null);
    lab.load(trace, { autoplay: true });
    fitStage();
  }

  function loadPreset(id) {
    presetSel.value = id;
    if (id === 'empty') {
      samples = [];
      renderSamples();
      setTable([], 'Empty table: every packet is dropped. Add a route, for example 0.0.0.0/0 → eth0, the default route.', { addr: address });
      return;
    }
    const P = lpm.PRESETS[id] || lpm.PRESETS[DEFAULT_PRESET];
    samples = [...P.samples];
    renderSamples();
    const { routes } = lpm.parseTable(P.table);
    setTable(routes, `Loaded “${P.label}”: ${plural(routes.length, 'route')}. Press Look up to send ${P.address} through the table, or try one of the addresses below the form.`, { addr: lpm.parseIPv4(P.address) });
  }

  function importText() {
    const { routes, errors } = lpm.parseTable(textArea.value, { max: MAX_ROUTES });
    textErrors.replaceChildren(...errors.map((e) => h('li', {}, `Line ${e.line} (“${e.text}”): ${e.message}`)));
    textErrors.hidden = !errors.length;
    if (errors.length) { lab.say(`The text has ${plural(errors.length, 'problem')}; nothing was changed. See the list under the box.`); return; }
    samples = [];
    renderSamples();
    setTable(routes, `Imported ${plural(routes.length, 'route')} from the text box.`);
  }

  /* ---------- hash ---------- */
  function writeHash() {
    const value = encodeHash({ routes: table, address, scan: method === 'scan', bits: unibit });
    if (location.hash !== value) history.replaceState(null, '', `${location.pathname}${location.search}${value}`);
  }
  window.addEventListener('hashchange', () => {
    const s = parseHash(location.hash);
    if (s && encodeHash({ routes: s.routes, address: s.address, scan: s.scan, bits: s.bits }) !== encodeHash({ routes: table, address, scan: method === 'scan', bits: unibit })) applyHashState(s, 'Loaded the table from the link.');
  });
  function applyHashState(s, message) {
    method = s.scan ? 'scan' : 'trie';
    (s.scan ? methodScan : methodTrie).checked = true;
    unibit = s.bits;
    unibitBox.checked = unibit;
    view.sizes = sizes();
    samples = [];
    renderSamples();
    setTable(s.routes, `${message} ${plural(s.routes.length, 'route')}${s.address !== null ? `, destination ${lpm.formatIPv4(s.address)}` : ''}. Press Look up.`, { addr: s.address });
  }

  /* ---------- painting ---------- */
  function repaint(duration) { if (lastFrame) paint(lastFrame, duration); }

  lab.onFrame = (frame, info) => {
    lastFrame = frame;
    paint(frame, lab.tweenMs());
    if (frame.probe?.done && info.index === info.length - 1) renderResult('done');
    else if (frame.probe && !frame.probe.kind && currentTrace) renderResult('pending', frame);
  };

  function paint(frame, duration) {
    const display = displayOf(frame.trie);
    const hl = unibit ? { ...frame.highlight } : lpm.projectHighlight(display, frame.highlight);
    view.render({ tree: display, highlight: hl }, { duration });
    renderStrip(frame);
    renderTable(frame);
    renderText(frame, display);
    renderStats();
  }

  function renderStrip(frame) {
    const p = frame.probe;
    if (!p) { strip.hidden = true; return; }
    strip.hidden = false;
    const isPrefix = p.kind === 'prefix';
    const other = isPrefix ? null : p.compare || p.best || null;
    const bracket = isPrefix ? p.len : other ? other.prefix.len : 0;
    const addrBits = lpm.toBits(p.addr);
    const otherBits = other ? lpm.toBits(other.prefix.addr) : '';
    const octets = [];
    for (let o = 0; o < 4; o++) {
      const top = [], bottom = [];
      for (let j = 0; j < 8; j++) {
        const i = o * 8 + j;
        const cls = ['lpm-bit'];
        if (i < p.read) cls.push('is-read');
        if (p.bit === i) cls.push(p.compare ? 'is-diff' : 'is-current');
        if (i < bracket) cls.push('in-prefix');
        if (isPrefix && i >= p.len) cls.push('is-dontcare');
        top.push(h('span', { class: cls.join(' '), text: isPrefix && i >= p.len ? '·' : addrBits[i] }));
        if (other) {
          const bc = ['lpm-bit', 'lpm-bit--prefix'];
          if (i < other.prefix.len) bc.push('in-prefix'); else bc.push('is-dontcare');
          if (p.bit === i && p.compare) bc.push('is-diff');
          bottom.push(h('span', { class: bc.join(' '), text: i < other.prefix.len ? otherBits[i] : '·' }));
        }
      }
      octets.push(h('span', { class: 'lpm-octet' },
        h('span', { class: 'lpm-octet__dec', text: String((p.addr >>> (24 - o * 8)) & 255) }),
        h('span', { class: 'lpm-octet__bits' }, ...top),
        other ? h('span', { class: 'lpm-octet__bits' }, ...bottom) : ''));
    }
    const A = lpm.formatIPv4(p.addr);
    let note;
    if (isPrefix) note = `prefix ${A}/${p.len}: only the first ${plural(p.len, 'bit')} count${p.bit !== null ? ` · bit ${p.bit + 1}` : ''}`;
    else if (p.compare) note = `comparing with ${lpm.formatRoute(p.compare)}${p.bit !== null ? ` · differs at bit ${p.bit + 1}` : ' · match'}`;
    else if (p.done) note = p.best ? `chosen: ${lpm.formatRoute(p.best)} · ${plural(p.best.prefix.len, 'bit')} matched` : 'no route matches';
    else if (p.bit !== null) note = `bit ${p.bit + 1} of 32${p.best ? ` · best so far ${lpm.formatRoute(p.best)}` : ''}`;
    else note = p.best ? `best so far ${lpm.formatRoute(p.best)}` : 'address bits, most significant first';
    strip.replaceChildren(
      h('span', { class: 'lpm-strip__head' }, h('span', { class: 'lpm-strip__addr', text: isPrefix ? `${A}/${p.len}` : A }), h('span', { class: 'lpm-strip__note', text: note })),
      h('span', { class: 'lpm-strip__octets' }, ...octets),
      other ? h('span', { class: 'lpm-strip__rows-hint', text: `top: ${isPrefix ? 'prefix' : 'address'} · bottom: ${p.compare ? 'route being compared' : 'best route so far'} (· = bits the prefix ignores)` }) : '');
  }

  function renderTable(frame) {
    const best = frame.highlight.best;
    const done = !!frame.probe?.done;
    const scanIdx = frame.scan ? frame.scan.index : -1;
    const scanTrace = !!currentTrace && currentTrace.includes(frame) && currentTrace.some((f) => f.scan);
    const scanned = frame.scan ? frame.scan.index : scanTrace && done ? table.length : -1;
    tbody.replaceChildren(...table.map((r, i) => {
      const key = lpm.routeKey(r);
      const cls = [];
      if (best === key) cls.push(done ? 'is-chosen' : 'is-best');
      if (i === scanIdx) cls.push('is-compare', frame.scan.matched ? 'is-match' : 'is-nomatch');
      else if (scanned >= 0 && i < scanned) cls.push('is-scanned');
      const status = best === key ? (done ? ' (chosen)' : ' (best so far)') : i === scanIdx ? (frame.scan.matched ? ' (matches)' : ' (no match)') : '';
      return h('tr', { class: cls.join(' ') },
        h('td', { class: 'lpm-table__n', text: String(i + 1) }),
        h('td', { class: 'mono' }, lpm.formatPrefix(r.prefix), status ? h('span', { class: 'sr-only', text: status }) : ''),
        h('td', { class: 'mono', text: r.nextHop }),
        h('td', { class: 'lpm-table__act' },
          h('button', { type: 'button', class: 'btn btn--small', title: `Send a packet to a random address inside ${lpm.formatPrefix(r.prefix)}`, 'aria-label': `Send a packet into ${lpm.formatPrefix(r.prefix)}`, onclick: () => sendInto(r) },
            h('span', { class: 'lpm-act__icon', 'aria-hidden': 'true', text: '➤' }), h('span', { class: 'lpm-act__text', text: ' Send' })),
          h('button', { type: 'button', class: 'btn btn--small btn--danger', title: `Delete ${lpm.formatRoute(r)}`, 'aria-label': `Delete route ${lpm.formatRoute(r)}`, onclick: () => deleteRoute(r) },
            h('span', { class: 'lpm-act__icon', 'aria-hidden': 'true', text: '✕' }), h('span', { class: 'lpm-act__text', text: ' Delete' }))));
    }));
    if (!table.length) tbody.append(h('tr', {}, h('td', { colspan: '4', class: 'lpm-table__empty', text: 'No routes. Every packet will be dropped.' })));
  }

  function renderResult(state, frame) {
    result.replaceChildren();
    if (!lastLookup || state === null) {
      result.append(h('p', { class: 'lpm-result__idle', text: 'Send a packet to see where it goes.' }));
      return;
    }
    const L = lastLookup;
    const A = lpm.formatIPv4(L.addr);
    if (state === 'pending') {
      const best = frame?.probe?.best;
      result.append(h('p', { class: 'lpm-result__idle' }, `Looking up `, h('strong', { class: 'mono', text: A }), ` with ${L.method === 'trie' ? 'the binary trie' : 'a linear scan'}… `,
        best ? `best so far: ${lpm.formatRoute(best)}` : 'no match yet'));
      return;
    }
    result.append(
      h('p', { class: `lpm-result__main${L.route ? '' : ' is-drop'}` },
        h('span', { class: 'mono', text: A }), h('span', { class: 'lpm-result__arrow', 'aria-hidden': 'true', text: ' → ' }),
        L.route ? h('strong', { class: 'lpm-result__hop', text: L.route.nextHop }) : h('strong', { class: 'lpm-result__hop', text: 'dropped' })),
      h('p', { class: 'lpm-result__why', text: L.route ? `Longest match ${lpm.formatPrefix(L.route.prefix)} (${plural(L.route.prefix.len, 'bit')} of 32).` : 'No route matches and there is no default route 0.0.0.0/0.' }),
      h('p', { class: 'lpm-result__cmp' }, h('span', { class: L.method === 'trie' ? 'is-on' : '' }, `Binary trie: ${plural(L.visits, 'node visit')} (${plural(L.bits, 'bit')} read)`), ' · ',
        h('span', { class: L.method === 'scan' ? 'is-on' : '' }, `Linear scan: ${plural(L.comparisons, 'route check')}`)),
      L.firstMatch && L.route && L.firstMatch !== L.route ? h('p', { class: 'lpm-result__warn', text: `First match in table order would be ${lpm.formatRoute(L.firstMatch)}: wrong.` }) : '');
  }

  function renderText(frame, display) {
    const roles = frame.highlight.nodes;
    const parts = [];
    parts.push(h('h4', { class: 'tv__title', text: 'Forwarding table' }));
    if (table.length) {
      parts.push(h('ol', { class: 'lpm-tv-table' }, ...table.map((r) => {
        const k = lpm.routeKey(r);
        return h('li', {}, h('span', { class: 'mono', text: `${k} → ${r.nextHop}` }), frame.highlight.best === k ? (frame.probe?.done ? ' (chosen)' : ' (best so far)') : '');
      })));
    } else parts.push(h('p', { text: 'The table is empty.' }));
    if (frame.probe) {
      const p = frame.probe;
      parts.push(h('p', { class: 'tv__intro' }, `${p.kind === 'prefix' ? 'Prefix' : 'Address'} `, h('span', { class: 'mono', text: p.kind === 'prefix' ? `${lpm.formatIPv4(p.addr)}/${p.len}` : lpm.formatIPv4(p.addr) }), ' in binary: ',
        h('span', { class: 'mono', text: lpm.groupBits(p.kind === 'prefix' ? lpm.toBits(p.addr, p.len) : lpm.toBits(p.addr)) }),
        p.bit !== null && p.bit !== undefined ? ` (bit ${p.bit + 1} highlighted).` : '.'));
    }
    parts.push(h('h4', { class: 'tv__title', text: `Binary trie (${unibit ? 'every node' : 'empty one-child chains shown as one edge'})` }));
    parts.push(h('p', { class: 'tv__intro', text: 'Each node shows the prefix it stands for; “0” and “1” are its children, with the bits on the way there.' }));
    const item = (n) => {
      const role = roles[n.key];
      const label = n.route ? `${lpm.formatPrefix(n.route.prefix)} → ${n.route.nextHop}` : `${lpm.nodeName(n)} (no route)`;
      const li = h('li', {},
        h('span', { class: 'tv__side', text: n.bits === '' ? 'root' : `${n.edgeBits.length > 8 ? `${n.edgeBits.length} bits` : n.edgeBits}` }),
        h('span', { class: `tv__key${role ? ` tv__key--${role}` : ''}`, text: label }), role ? ` (${ROLE_WORDS[role] || role})` : '');
      const kids = [n.left, n.right].filter(Boolean);
      if (kids.length) li.append(h('ul', {}, ...kids.map(item)));
      return li;
    };
    parts.push(h('ul', { class: 'tv' }, item(display)));
    lab.textView.replaceChildren(...parts);
  }

  function renderStats() {
    const s = lpm.stats(trie);
    const drawn = (() => { let c = 0; const w = (n) => { if (!n) return; c++; w(n.left); w(n.right); }; w(displayOf(trie)); return c; })();
    const stat = (label, value, note) => h('div', { class: 'stat' }, h('dt', { text: label }), h('dd', { text: value }, note ? h('span', { class: 'stat__note', text: note }) : ''));
    lab.stats.replaceChildren(h('dl', { class: 'stats' },
      stat('Routes', String(s.routes), `max ${MAX_ROUTES}`),
      stat('Trie nodes', String(s.nodes), unibit ? 'all drawn' : `${drawn} drawn`),
      stat('Depth', `${s.depth} bits`, 'longest prefix'),
      stat('Last lookup', lastLookup ? `${lastLookup.visits} vs ${lastLookup.comparisons}` : '—', 'trie visits vs scan checks')));
  }

  /* ---------- start ---------- */
  const fromHash = parseHash(location.hash);
  if (fromHash) applyHashState(fromHash, 'Loaded the forwarding table from the link:');
  else {
    loadPreset(DEFAULT_PRESET);
  }

  // test hook
  lab.lpm = {
    get table() { return table; }, get trie() { return trie; }, get address() { return address; },
    seed(fn) { rng = fn; }, lookUp, loadPreset, sendInto,
  };
}
