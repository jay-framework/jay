# Changelog

## Unreleased

- **Dev server under a path prefix behind a reverse proxy (DL#274).** With `JAY_DEV_SERVER_BASE=/x/`
  (`devServer.base`) the dev server serves every jay URL — pages, public files, sitemap, actions,
  polled action results, freeze, health, Vite client and HMR — only under `/x/`; outside it answers
  `404` and `GET /x` redirects to `/x/`. Dev pages get `window.__jay.base`, which the action caller,
  result polls, freeze shortcut and page-reload HMR honour. Printed URLs include the base. New
  dev-only `DEV_SERVER_SERVICE` hooks `addMiddleware` / `addUpgradeHandler` run ahead of Vite after
  Vite's own `#` / host checks. Production serving is unchanged.
- **Breaking (DL#261):** `HTML-STRING-TRUST` → `HTML-CONTENT-TRUST`, and `allow-html-string` →
  `allow-html-content`.
- **New (DL#257):** pages are served as markdown too: `Accept: text/markdown`, or `/x.md` and `/index.md`.
  Every page response carries `Vary: Accept`, a `Link` header and a `<link rel="alternate"
type="text/markdown">` tag. An unknown path asked for as markdown gets the 404 page as markdown, or a
  `# Not found` fallback. This works in `jay-stack dev`, `jay-stack serve` and `createJayFetchHandler`.
  Turn it off with `.jay` `site.markdown: false`. `jay-stack validate` also compiles the markdown target.
  New designer guide: `agent-kit/designer/markdown.md`.
- **Behaviour change:** `createJayFetchHandler` now renders the 404 error page for unmatched paths, as
  `jay-stack serve` does, instead of plain `Not Found`.

## 0.26.8 (2026-12-06)

- **Agent-kit: reduced motion (DL#252).** `component-refs.md` gates `behavior: 'smooth'` on
  `prefers-reduced-motion` (reduced motion uses `'instant'`); `validation-guide.md` lists the new
  `design-system:` reduced-motion suppression keys.
- **Touch listener validate warning (DL#248).** `jay-stack validate` warns `swipe-touch-listener` on
  `addEventListener('touchstart'|…)`, `ontouch*` ref handlers and `.ontouch* =` assignments in a component `.ts`; build swipes with
  CSS scroll-snap or pointer events. Comments and strings are ignored. Suppress one line with `// jay-gesture: allow`.
- **Scroll-lock validate warning (DL#244).** `jay-stack validate` warns `body-style-overflow` on
  `document.body.style.overflow` / `document.documentElement.style.overflow` (also `overflowX` /
  `overflowY`, `style['overflow…']` and `style.setProperty('overflow…', …)`) in a component `.ts`. Use
  `<dialog>.showModal()` with CSS `html:has(dialog:modal) { overflow: hidden }`. Suppress one line with
  `// jay-dom: allow`. The message points at `agent-kit/designer/focus-and-dialogs.md` when
  `@jay-framework/a11y-validator` is installed.
- Internal (not part of the package entry): the component `.ts` checks (direct DOM access, INP, touch
  listeners) now read each component file once per validate run, so a `page.ts` shared by several
  jay-html files in one folder is scanned and reported once. Duplicate DOM-access warnings for a
  shared `page.ts` are gone.
- **INP responsiveness validate rules (DL#249).** `jay-stack validate` warns on code in a page's
  interactive constructor (the function passed to `.withInteractive(...)` in `<name>.ts` / `page.ts`):
  - `inp/blocking-dialog` — `alert(` / `confirm(` / `prompt(` (bare or `window.`), which block the main
    thread. Use an in-app dialog driven by ViewState.
  - `inp/settimeout-zero-yield` — `setTimeout(fn, 0)` used to yield. Use `scheduler.yield()` with a
    fallback.
  - Suppress one line with `// jay-inp: allow`. New guide: `agent-kit/developer/responsiveness-guide.md`.
- **html-safety validate rules (DL#242).** `jay-stack validate` reports:
  - `HTML-STRING-TRUST` (warning) — a jay-html text binding resolves to an `html-string` contract tag
    (rendered as raw HTML; Jay sanitizes it nowhere). Suppress per page with
    `jay-stack: { allow-html-string: ["<key>.<tag path>"] }` or `jay-validations="HTML-STRING-TRUST"` on the
    headless import.
  - `RAW-HTML-SINK` (warning) — `innerHTML =`, `outerHTML =`, `insertAdjacentHTML(`, `document.write(` in the
    component `.ts`. Suppress one line with `// jay-validations: RAW-HTML-SINK <reason>` (reason required).
  - `INLINE-EVENT-HANDLER` (error) — `on*` attributes in jay-html. Suppress with
    `jay-stack: { allow-inline-handler: ["<element>@<attr>"] }`.
  - `JAVASCRIPT-URL` (error) — static `href`/`src`/`action`/`formaction`/`xlink:href` with a `javascript:`,
    `vbscript:` or `data:text/html` URL. Suppress with `jay-stack: { allow-javascript-url: ["<value>"] }`.
