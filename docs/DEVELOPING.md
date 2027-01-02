# Developing brunalimaa.github.io

## CS Glossary (`/cs/`)

A separate area with its own "lab notebook" look (it never loads `css/theme.css` or `js/common.js`):
an interactive computer-science glossary, linked from the nav (`NAV_ITEMS` in `js/common.js`) and the
level select on the About page.

```
cs/
  index.html                 home: area sections + topic cards, rendered from the manifest
  topics.js                  THE manifest: AREAS and TOPICS (status: published | draft | soon)
  _template/topic.html       copy this to start a topic (not in the manifest)
  css/glossary.css           design tokens, layout, prose, lab window, tree styles, dark mode
  assets/                    logo + one doodle icon per area (used as CSS masks)
  lib/shell.js               header, search ("/"), sidebar drawer, breadcrumb, meta, prev/next, home
  lib/components/            <cs-lab> window, <cs-cite> footnotes, <cs-term> popovers, <cs-callout>
  lib/engine/stepper.js      plays a trace frame by frame (play/pause/step/speed)
  lib/viz/tree.js            pure tidy binary-tree layout + animated SVG drawer (reusable; optional
                             sublabels, edge labels/roles, per-node radius, shrink-to-fit, straight-down only children)
  lib/viz/grid.js            pure gridworld layout + SVG drawer (Q-value wedges, arrows, agent, cursor)
  algos/bst.js               pure BST algorithms that return { result, trace }
  algos/qlearning.js         gridworld MDP, seeded ε-greedy Q-learning, value iteration (Q*)
  algos/lpm.js               IPv4 parsing, prefixes/masks, binary trie insert/delete/lookup, linear scan (traces)
  data-structures/binary-search-tree/   index.html (article) + lab.js (topic-local glue)
  classic-ai/q-learning/     index.html (article) + lab.js (topic-local glue)
  computer-networks/longest-prefix-match/   index.html (article) + lab.js (forwarding table, trie, bit strip)
tests/                       node --test: algorithms, tree + grid layout, stepper, manifest
```

**Adding a topic**

1. Copy `cs/_template/topic.html` to `cs/<area>/<topic-id>/index.html` and fill in the TODOs
   (`data-topic` must match the manifest id; every `<cs-cite ref="x">` needs an `<li id="src-x">` in Sources).
2. Put the algorithm in `cs/algos/<name>.js`: pure functions, no DOM, returning
   `{ result, trace }` where `trace` is a list of frozen snapshots `{ tree, highlight, message }`.
   Add property tests in `tests/algos/`.
3. If the page has a lab, write `lab.js` next to the page exporting `mount(lab)` (see the API at the
   top of `cs/lib/components/cs-lab.js`) and add `<cs-lab id="<lab>-lab" src="…/lab.js">`.
4. Add one entry to `TOPICS` in `cs/topics.js` with `status: "draft"`.
5. Run `npm test`. Drafts are only listed when the URL has `?drafts`
   (e.g. `/cs/?drafts`). After review, set `status: "published"` and `reviewed: "YYYY-MM-DD"`,
   and remove the page's draft banner.

All paths in `cs/` are root-absolute (`/cs/...`), which is right for this user site at the domain root.
Lab state is shareable through the URL hash, e.g. `/cs/data-structures/binary-search-tree/#lab-bst=50,30,70`.

## Tests

```sh
npm test        # node --test, no dependencies (Node 22+)
```

GitHub Actions runs the same command on every push and pull request (`.github/workflows/test.yml`).
Pages still deploys straight from `main`; there is no build step.

## Credits

All art, sounds (tiny WebAudio blips) and code are original. Fonts: "Press Start 2P" and
"Pixelify Sans" from Google Fonts. Inspired by the general look of retro 8-bit platformers.
