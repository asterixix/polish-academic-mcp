# pamcp.pl design

## Brief

Redesign of the project site, keeping the brand. Audience: researchers, librarians, lawyers and people who connect an AI assistant to Polish sources. Jobs of the site: connect the connector, find out whether a given database is covered, read the reference. Language: Polish.

Dials: variance 6, motion 3, density 5.

## Concept

- **Idea:** the site is a library catalogue of the databases the server can open.
- **Metaphor:** catalogue cards and shelf marks. Every source carries its id in monospace, like a signature.
- **Signature:** the live filter on the home page over the whole catalogue, insensitive to Polish diacritics.
- **Emotion:** calm and precise. The visitor sees at once what this is and whether their source is in it.
- **Motion verb:** pull a card. Buttons lift one pixel, catalogue entries draw a tab on their left edge. Nothing else moves, and nothing moves at rest (deliberate).
- **Screenshot:** the catalogue grid with a query typed in.

## System

- **Colour:** brand purple `#36054f` is the only accent (`#dcbcf0` in dark). Neutrals are tinted towards it. Tokens live in `src/styles/global.css`, themes switch on `html[data-theme]`. ORCID green stays on the ORCID button because it is their brand.
- **Type:** Geist for text, Geist Mono for ids, commands and counts. Both self-hosted.
- **Shape:** controls 10px, containers 14px, chips and badges pill.
- **Layout:** `max-w-6xl` column. Home: split hero, catalogue grid, tool list, comparison table. Docs: sidebar from `lg`, scrolling strip below.
- **Motion:** CSS only, plus native cross-document view transitions. Reduced motion turns both off.

## Rules that keep it fast

- Pages are static HTML. React renders them at build time and ships no JavaScript, except the `login`, `account` and `admin` islands.
- Interactivity on public pages is `data-` attributes handled by `src/scripts/`.
- No third-party requests on page load. README badge images become text.
- No animation library, smooth-scroll library or WebGL.

## Gotchas

- `buttonVariants()` used outside the `Button` component is not passed through `cn`, so two utilities for the same property must not appear in one variant string.
- Workers serves static pages without running the Worker. Security headers live in `public/_headers`, and any path the Worker must handle belongs in `run_worker_first` in `../wrangler.jsonc`.
- A visually hidden input inside a horizontal scroller needs a positioned parent, otherwise it widens the page.
