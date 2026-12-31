# Changelog

## Unreleased

- **Fix (DL#301):** async blocks in a table, a `<p>` or an `<svg>` show their content in place. A
  resolved `<tr>` or `<td>` appeared as bare text, a paragraph was split and did not hydrate, and an SVG
  `<text>` was not drawn. Rebuild the site to get the fix.
- **Fix (DL#299):** a promise in the fast ViewState that rejects before the page renders no longer ends the
  server process. An async value that contains a line break or `</script>` is shown; it stayed at "loading".
- **Fix (DL#300):** a value that contains `</script>` or `<!--<script>` no longer ends the page's inline
  script. Production pages, error pages and the dev server write page data escaped, and the client receives
  it unchanged. In dev such a page answered 500.
- **Fix (DL#294):** `jay-stack validate` reports a binding error once when several compile targets (element,
  SSR, Markdown) report the same message, and collapses a message one target repeats. Target prefixes remain
  only for target-specific messages, combined as `[SSR, Markdown]` when both report it.
- **New (DL#292):** with `sourceEditing`, `jay:inspectResult` has `node.bound: { text, attributes }`: does the
  element's own text come from a binding, and which of its attributes do.
- **Breaking (DL#291):** `jay-stack validate` reports `SCRIPT-IN-BODY` (error) for a `<script>` in the `<body>`,
  also with `jay-script="allow"`. Move it to the `<head>`, with `async` or `defer`.
- **Fix (DL#289):** `jay-stack sync` adds the headless imports a flattened template declares (plugin and
  local components, paths re-based) and flattens nested design-system regions the page did not declare.
  A page no longer fails to compile with `<jay:X> does not match any imported headless contract` after
  sync. A tag the page already imports from another contract is a sync error (rename one with `as=`);
  keyed template imports and differing plugin props are reported as warnings. `jay-stack validate` now
  finds template cycles through imports only a template declares, and suggests `jay-stack sync` for an
  unimported `<jay:X>` on a design-system page.
- **Feature (DL#290):** `jay-stack validate` warns `UNUSED-HEADLESS-IMPORT` for a headless import with no
  `<jay:TAG>` in the body (pages and component templates); suppress with `jay-validations` on the import.
  Warning only: exit code, `dev` and `build` are unchanged.
- **Fix (DL#288):** `jay-stack validate` no longer crashes on valid code with `for (;;)` or object
  spread in a component file or its imports. A crash in code analysis now names the source file and
  line (`Code analysis failed at src/lib/carousel.ts:6: …`), also for plugin validators.
- **Docs (DL#284):** new plugin guide `code-validators.md`: validators that check component code with `ctx.code`.
- **Breaking (DL#284):** one suppression comment for warnings in component code:
  `// jay-allow: <prefix>/<rule>[, …] [-- reason]`, on the line or the line above. It replaces
  `jay-dom: allow`, `jay-gesture: allow`, `jay-inp: allow` and `jay-validations: RAW-HTML-SINK`, which no
  longer suppress anything; `jay-stack validate` warns on each one left and names its replacement.
- **Breaking (DL#284):** a warning in component code is reported at the code file: `file` is the `.ts` / `.js`
  path, with new `line` and `rule` fields, instead of the jay-html path and a `page.ts:12 —` message prefix.
  Rule names: `dom/direct-access`, `dom/body-style-overflow`, `gesture/swipe-touch-listener`,
  `inp/blocking-dialog`, `inp/settimeout-zero-yield`, `html/raw-sink`.
- **Behaviour change (DL#284):** the code checks parse the code. They also scan the files a component imports by
  relative path (`.ts` and `.js`; INP stays on the component's own file), follow aliases, and ignore comments,
  strings and local variables that shadow a global. INP also covers `makeJayComponent` constructors, and
  `html/raw-sink` also reports `innerHTML +=` and `document.writeln(`.
- **New (DL#284):** a validator plugin reads the component's parsed code from `ctx.code`, and its warnings with
  `rule` and `location` are suppressed by `jay-allow` like the built-in ones.
- **Breaking (DL#281):** page freezes are saved in `.jay-workbench/freezes/` at the project root instead of
  `build/dev/freezes/`. Commit the folder. Existing freezes are not migrated and the next `jay-stack dev`
  deletes them with the build folder; to keep any, copy them over first. A freeze can contain private data.
  New for editor tools: `DevServerService.ensureWorkbenchDir(name)`.
- **Docs:** agent-kit `component-refs.md` (developer and plugin) explains that a ref inside `forEach` is a
  collection with no `exec$` (use `map` / `find`), and when a signal change reaches the DOM.
- **Docs:** agent-kit `component-state.md` (developer and plugin) warns never to create memos, signals or
  effects inside a component's `render`; create them in the constructor and expose only the getter.
- **New (DL#278):** page variants. `page.<name>.jay-html` beside `page.jay-html` is another design for
  the same route, `page.ts` and contract. `jay-stack dev` serves it at `?_jay_page_variant=<name>`;
  production ignores variants. `DevServerService.listRoutes()` reports `pageVariants`, and
  `PAGE_VARIANT_QUERY_PARAM` is exported from `@jay-framework/dev-server`. `jay-stack validate` adds
  `PAGE-VARIANT-NAME`, `PAGE-VARIANT-CONTRACT` and `PAGE-VARIANT-ORPHAN`. New designer guide:
  `agent-kit/designer/page-variants.md`.
- **New (DL#275):** the CLI is installed as `jay-stack` (matches the docs and `--help`); `jay-stack-cli`
  remains an alias. Setup hints print `jay-stack`.
- **Fix (DL#277):** the `lang` of a template's `<html>` is served. Dev, frozen, production and error pages
  always said `<html lang="en">`, so `<html lang="he">` was lost. `lang="{binding}"` works as in `<title>`.
  Pages without `lang` are still served as `en`. Rebuild a production site to pick it up.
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
- **New:** `validate-plugin` reports a component that a page can use as a `<jay:…>` region but that the plugin's
  `./client` entry doesn't export. The script of such a page failed in the browser.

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
