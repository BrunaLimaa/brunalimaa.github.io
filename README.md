# brunalimaa.github.io

Personal website of **Bruna Lima** — Computer Science student at UFRGS (Porto Alegre, Brazil).
A cute, rainbow/rose 8-bit platformer-style site: an **About me** page (Player 1 stats, power-ups,
levels = projects) and a personal **Agenda** page. Coins and XP you collect are saved in your browser.

Live at **https://brunalimaa.github.io/** (GitHub Pages, served from the `main` branch root).

## Structure

```
index.html        About me (home)
agenda.html       Personal agenda
404.html          "GAME OVER — CONTINUE?" page (uses root-absolute paths)
css/theme.css     Shared design system: tokens, pixel borders, buttons, panels, HUD, nav, sky, ground, FX
css/about.css     About page styles
js/common.js      Shared runtime: HUD, nav, sound, coins/XP store, toasts, confetti, modals, bonus blocks
js/about.js       About page interactions
css/agenda.css    Agenda page styles
js/agenda.js      Agenda controller (views, editor modal, shortcuts, rewards, import/export)
js/agenda/        core.js (pure date/recurrence/overlap/.ics logic), store.js (localStorage "bl.agenda.v1"),
                  views.js (HTML renderers), drag.js (pointer/touch drag & drop)
assets/*.svg      Original hand-made pixel art (avatar, heart, coin, star, blocks, bricks, clouds, hills…)
.nojekyll         Tells GitHub Pages to serve files as-is
```

No build step, no frameworks, no dependencies — just HTML, CSS and vanilla JavaScript (ES modules).
The site also hosts a **CS Glossary** at [`/cs/`](https://brunalimaa.github.io/cs/) (see below).

## Editing content

* Search the HTML for `<!-- EDIT ME -->` — those are placeholders waiting for your personal touch
  (fun facts, favorite item, current quest, project descriptions).
* **Skills** are the `.powerup` buttons in `index.html` (`#inventory`). Copy one `<li>` to add more;
  `--c` sets the icon colour, the text inside `.powerup__icon` is the 2–3 letter badge.
* **Projects** are the `.level-card` items in `#levels`. Each has a "WORLD x-y" label, description,
  tag chips (`px-chip px-chip--rose|lav|mint|gold|sky`) and a PLAY link to the repo.
* **Stat bars**: change `aria-valuenow` and `style="--v:N"` (0–10) together.
* Colours, fonts and spacing live as CSS custom properties at the top of `css/theme.css`.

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
  lib/viz/tree.js            pure tidy binary-tree layout + animated SVG drawer (reusable)
  algos/bst.js               pure BST algorithms that return { result, trace }
  data-structures/binary-search-tree/   index.html (article) + lab.js (topic-local glue)
tests/                       node --test: algorithms, tree layout, stepper, manifest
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

## Run locally

ES modules need a web server (opening the file directly won't work):

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

## Deploy

Push to the `main` branch of the `BrunaLimaa/brunalimaa.github.io` repository.
In *Settings → Pages* choose "Deploy from a branch", branch `main`, folder `/ (root)`.

## Credits

All art, sounds (tiny WebAudio blips) and code are original. Fonts: "Press Start 2P" and
"Pixelify Sans" from Google Fonts. Inspired by the general look of retro 8-bit platformers.
