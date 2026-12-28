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

## Editing content

* Search the HTML for `<!-- EDIT ME -->` — those are placeholders waiting for your personal touch
  (fun facts, favorite item, current quest, project descriptions).
* **Skills** are the `.powerup` buttons in `index.html` (`#inventory`). Copy one `<li>` to add more;
  `--c` sets the icon colour, the text inside `.powerup__icon` is the 2–3 letter badge.
* **Projects** are the `.level-card` items in `#levels`. Each has a "WORLD x-y" label, description,
  tag chips (`px-chip px-chip--rose|lav|mint|gold|sky`) and a PLAY link to the repo.
* **Stat bars**: change `aria-valuenow` and `style="--v:N"` (0–10) together.
* Colours, fonts and spacing live as CSS custom properties at the top of `css/theme.css`.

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
