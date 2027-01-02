/**
 * topics.js — THE manifest of the CS Glossary. Single source of truth for the home
 * page, sidebar, search, breadcrumbs and prev/next links.
 *
 * Adding a topic = one entry in TOPICS (see README "CS Glossary → adding a topic").
 *
 * Topic fields
 *   id        unique kebab-case id (also the folder name)
 *   area      id of an entry in AREAS
 *   title     display title
 *   path      root-absolute URL of the topic folder ("/cs/<area>/<id>/"), null for "soon"
 *   summary   one sentence for cards and search
 *   aliases   extra search words
 *   status    "published" | "draft" (hidden unless ?drafts) | "soon" (placeholder card, no page)
 *   added     ISO date the page was first pushed (null for "soon")
 *   reviewed  ISO date of Bruna's last review (null until reviewed; required for "published")
 *   labs      ids of interactive labs on the page
 *   sources   short references (full citations live in the page's Sources list)
 *
 * Area accents: `accent` (decorative fills/borders), `ink` (accent text on light),
 * `inkDark` (accent text on dark). Each `ink` must meet WCAG AA (4.5:1) on its background.
 */

export const AREAS = [
  { id: 'data-structures', title: 'Data structures', icon: '/cs/assets/icon-data-structures.svg', accent: '#2ec4a6', ink: '#0a6b58', inkDark: '#5fe0c4', blurb: 'How data is organised so the operations you need are fast.' },
  { id: 'classic-ai', title: 'Classic AI', icon: '/cs/assets/icon-classic-ai.svg', accent: '#ff9f1c', ink: '#9a4a00', inkDark: '#ffb85c', blurb: 'Search, planning and reasoning, from BFS to A*.' },
  { id: 'machine-learning', title: 'Machine learning', icon: '/cs/assets/icon-machine-learning.svg', accent: '#9b5de5', ink: '#6a2fb0', inkDark: '#c39bff', blurb: 'Learning from data: regression, clustering, neural networks and transformers.' },
  { id: 'computer-architecture', title: 'Computer architecture', icon: '/cs/assets/icon-computer-architecture.svg', accent: '#3a86ff', ink: '#1a52b8', inkDark: '#8ab6ff', blurb: 'What happens inside the CPU: pipelines, caches and memory.' },
  { id: 'operating-systems', title: 'Operating systems', icon: '/cs/assets/icon-operating-systems.svg', accent: '#ef476f', ink: '#ad1240', inkDark: '#ff8fab', blurb: 'The layer that shares one machine between many programs.' },
  { id: 'processes-threads', title: 'Processes & threads', icon: '/cs/assets/icon-processes-threads.svg', accent: '#f6c90e', ink: '#735a00', inkDark: '#ffe066', blurb: 'Running many things at once: scheduling, concurrency and synchronisation.' },
  { id: 'computer-networks', title: 'Computer networks', icon: '/cs/assets/icon-computer-networks.svg', accent: '#8ac926', ink: '#3d6a0c', inkDark: '#a6e05a', blurb: 'How packets find their way: addressing, forwarding, routing and congestion control.' },
];

const soon = (id, area, title, summary, aliases = []) => ({ id, area, title, path: null, summary, aliases, status: 'soon', added: null, reviewed: null, labs: [], sources: [] });

export const TOPICS = [
  {
    id: 'binary-search-tree',
    area: 'data-structures',
    title: 'Binary search tree',
    path: '/cs/data-structures/binary-search-tree/',
    summary: 'Keys kept in order inside a binary tree: search, insert and delete in time proportional to the height.',
    aliases: ['bst', 'tree', 'search tree', 'successor', 'in-order', 'inorder traversal', 'hibbard deletion'],
    status: 'published',
    added: '2026-12-29',
    reviewed: '2026-12-29',
    labs: ['bst'],
    sources: ['CLRS 4e ch. 12', 'Sedgewick & Wayne, Algorithms 4e §3.2', 'Knuth, TAOCP vol. 3 §6.2.2'],
  },
  soon('red-black-tree', 'data-structures', 'Red-black tree', 'A self-balancing BST: colours and rotations keep the height logarithmic.', ['rb tree', 'balanced', 'rotation']),
  soon('heaps', 'data-structures', 'Heaps & priority queues', 'A tree packed into an array that always knows its smallest (or largest) item.', ['heap', 'priority queue', 'heapsort']),
  soon('hash-tables', 'data-structures', 'Hash tables', 'Constant expected-time lookup by scattering keys into buckets.', ['hash map', 'dictionary']),
  soon('graphs', 'data-structures', 'Graphs & shortest paths', 'Vertices, edges and the classic algorithms that walk them.', ['dijkstra', 'bfs', 'graph']),
  {
    id: 'q-learning',
    area: 'classic-ai',
    title: 'Q-learning',
    path: '/cs/classic-ai/q-learning/',
    summary: 'Learn good actions from rewards alone: a table of action values, nudged after every move, on an editable gridworld.',
    aliases: ['reinforcement learning', 'rl', 'td learning', 'temporal difference', 'epsilon-greedy', 'bellman', 'mdp', 'q-table', 'sarsa', 'gridworld'],
    status: 'published',
    added: '2026-12-31',
    reviewed: '2027-01-01',
    labs: ['q-learning'],
    sources: ['Sutton & Barto, RL 2e ch. 3, §6.4–6.5', 'Watkins & Dayan 1992', 'Watkins 1989', 'Russell & Norvig, AIMA 4e ch. 17, 22', 'Mnih et al. 2015'],
  },
  soon('uninformed-search', 'classic-ai', 'Uninformed search', 'BFS, DFS and uniform-cost search on an editable grid.', ['bfs', 'dfs', 'ucs']),
  soon('a-star', 'classic-ai', 'A* search', 'Best-first search guided by a heuristic.', ['astar', 'heuristic']),
  soon('linear-regression', 'machine-learning', 'Linear regression & gradient descent', 'Fit a line by walking downhill on the loss.', ['regression', 'gradient descent']),
  soon('k-means', 'machine-learning', 'k-means clustering', 'Group points around moving centroids.', ['clustering', 'kmeans']),
  soon('neural-networks', 'machine-learning', 'Neural networks & backprop', 'Layers of simple units trained by the chain rule.', ['backpropagation', 'mlp']),
  soon('transformers', 'machine-learning', 'Transformers & attention', 'The architecture behind modern language models.', ['attention', 'llm']),
  soon('pipelining', 'computer-architecture', 'Pipelining & hazards', 'Overlapping instructions, and what goes wrong when they collide.', ['pipeline', 'hazard', 'forwarding']),
  soon('caches', 'computer-architecture', 'Caches', 'Small, fast memories that guess what you will need next.', ['cache', 'memory hierarchy']),
  soon('virtual-memory', 'operating-systems', 'Virtual memory & paging', 'Every process gets its own address space.', ['paging', 'tlb', 'page table']),
  soon('cpu-scheduling', 'processes-threads', 'CPU scheduling', 'FCFS, SJF, round robin and MLFQ on a Gantt chart.', ['scheduler', 'round robin', 'mlfq']),
  soon('processes-vs-threads', 'processes-threads', 'Processes vs threads', 'What is shared, what is private, and why it matters.', ['thread', 'process', 'concurrency']),
  {
    id: 'longest-prefix-match',
    area: 'computer-networks',
    title: 'IP forwarding: longest-prefix match',
    path: '/cs/computer-networks/longest-prefix-match/',
    summary: 'How a router picks the outgoing link for a packet: the most specific matching prefix wins, found bit by bit in a binary trie.',
    aliases: ['lpm', 'longest prefix match', 'forwarding table', 'routing table', 'cidr', 'subnet', 'prefix', 'binary trie', 'ip lookup', 'router'],
    status: 'draft',
    added: '2027-01-02',
    reviewed: null,
    labs: ['lpm'],
    sources: ['Kurose & Ross 8e ch. 4', 'RFC 4632 (CIDR)', 'RFC 1812 §5.2.4.3', 'Varghese, Network Algorithmics ch. 11', 'Ruiz-Sánchez et al. 2001'],
  },
  soon('subnetting', 'computer-networks', 'Subnetting & CIDR', 'Carve an address block into subnets and sum routes back up.', ['subnet mask', 'cidr', 'supernetting', 'aggregation']),
  soon('link-state-routing', 'computer-networks', 'Link-state routing with Dijkstra', 'Every router maps the whole network and computes its own shortest paths.', ['ospf', 'dijkstra', 'routing']),
  soon('tcp-congestion-control', 'computer-networks', 'TCP congestion control', 'Slow start, AIMD and what TCP does when a packet is lost.', ['slow start', 'aimd', 'congestion window', 'tcp reno']),
];

export const areaById = (id) => AREAS.find((a) => a.id === id) || null;
export const topicById = (id) => TOPICS.find((t) => t.id === id) || null;

/** Topics that get a page and a link. Drafts only when `drafts` is true. */
export function visibleTopics({ drafts = false } = {}) {
  return TOPICS.filter((t) => t.status === 'published' || (drafts && t.status === 'draft'));
}
