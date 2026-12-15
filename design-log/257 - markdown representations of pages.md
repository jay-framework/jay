# Design Log #257 — Markdown Representations of Pages (a markdown server target)

**Status: [Implemented]**. Child of [DL#212](212%20-%20agent-readability%20of%20generated%20sites.md).
Source: ora scan of `jay-framework.dev`, 2026-12-07. Six failing checks share one missing capability.

## Decisions for the Implementer (TL;DR)

1. **A new compile target, not an HTML→markdown converter.** `compiler-jay-html` gets
   `generateMarkdownElementFile(jayFile)` beside `generateServerElementFile`
   (`jay-target/jay-html-compiler-server.ts:1193`). It emits a per-route module exporting
   `renderMarkdown(vs, ctx)`, the markdown twin of `renderToStream`. It is "just another server rendering
   file per route" (DL#98, DL#144).
2. **Same data as the HTML response.** The markdown branch runs in the same request handler, after the
   slow entry is resolved and the fast phase has run, on the same merged `fullViewState`
   (`production-server/lib/serve/fetch-page-handler.ts:163-171`). No build-time render, no extra data path.
3. **On by default.** Every route gets a markdown element. Opt-out: `.jay` `site.markdown: false`.
4. **Negotiation and URLs:** `Accept: text/markdown` preferred over `text/html` → markdown;
   `/x.md` and `/index.md` → markdown for `/x` and `/`. Every page response carries `Vary: Accept`,
   an RFC 8288 `Link` header and a `<link rel="alternate" type="text/markdown">` head tag.
5. **Markdown 404** comes for free: error pages (DL#218) are compiled jay-html, so they get a markdown
   element too. Fallback when no 404 page exists: `# Not found` + links to `/llms.txt` and `/sitemap.xml`.
6. **Rich content uses `html-content` ([DL#261](261%20-%20html-content%20type.md)), with no converter.** The
   markdown target emits `markdownOf(v)`: the value's `markdown` when the producer gives one (the
   `markdown` plugin gives its source), else its HTML as is (CommonMark allows raw HTML).
   **Dev compiles the markdown target from the original jay-html**, like production (DL#144), and renders
   it with the merged slow+fast ViewState (`dev-server/lib/dev-server.ts:818-824`), so dev's
   `slowRenderTransform` never bakes content into the markdown template.
7. **The markdown holds the page's content landmarks, not its chrome.** The goal is that the menu, header
   and footer do not repeat on every page. The compiler selects statically, in document order:
   - `<main>`: always included;
   - `<article>` outside `<main>`: included;
   - `<aside>` outside `<main>`: **must be marked** `jay-markdown="include"` (editorial: related reading,
     author bio) or `jay-markdown="exclude"` (promotional: ads, newsletter sign-up, cross-sell). Unmarked →
     included, with a validation warning;
   - everything else outside them (`header`, `nav`, `footer`, layout wrappers): not emitted.

   **No `<main>` → the whole page is emitted, and `jay-stack validate` warns** (the existing
   missing-`<main>` SEO check, with its message extended to say the markdown twin will repeat site chrome).

8. **`jay-markdown="include" | "exclude"` is the one new attribute.** Required on `<aside>` outside
   `<main>`; honored on any element (e.g. include a footer contact block, exclude a promo block inside
   `<main>`). It is compile-time only and is stripped from the HTML targets.

## Problem

Agents that land on a Jay page can only get HTML. The failing ora checks:

| Check                       | Missing                                                               |
| --------------------------- | --------------------------------------------------------------------- |
| `markdown-negotiation`      | `Accept: text/markdown` still returns HTML; no `/llms.md`/`/index.md` |
| `markdown-negotiation-vary` | no `Vary: Accept` (got `accept-encoding`)                             |
| `markdown-url-fallback`     | no `/index.md`, no `/<page>.md` twins                                 |
| `markdown-link-alternate`   | no `<link rel="alternate" type="text/markdown">`                      |
| `link-headers-discovery`    | no RFC 8288 `Link:` response headers                                  |
| `agent-friendly-404`        | 404 status is correct, but there is no markdown body                  |

Together they are worth about 8 points.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                                          | Solves / constrains                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server-element target (`jay-html-compiler-server.ts`, DL#94/#98/#144)                              | **Template for the design.** Walks the jay-html tree with all scopes lexical (DL#193), inlines headless instances via `vs.__headlessInstances` (`:242`), handles `forEach`/`if`/async groups. The markdown target reuses this traversal with a different emitter. |
| Production build (`production-build/lib/builder/server-element-compile.ts:56`)                     | Compiles one server element per route; the markdown element is compiled in the same step.                                                                                                                                                                         |
| Route manifest (`production-server/lib/types.ts:33/71/103`, `serverElementPath`)                   | Gets a sibling `markdownElementPath`.                                                                                                                                                                                                                             |
| Request path (`fetch-page-handler.ts`)                                                             | Slow entry → fast phase → `fullViewState` → head tags → server element. The markdown branch forks after head tags.                                                                                                                                                |
| Dev SSR (`stack-server-build/lib/generate-ssr-response.ts:415-507`, `compileAndLoadServerElement`) | Dev compiles server elements on demand and caches them; the markdown element is compiled and cached the same way, but from the original jay-html, not the slow-rendered copy (TL;DR 6).                                                                           |
| Error pages (DL#218, `production-server/lib/serve/render-error-page.ts`)                           | Already compiled per status; get a markdown element for the markdown 404.                                                                                                                                                                                         |
| `markdown` plugin (`plugins/markdown`, `markdown-pages.jay-contract`)                              | Exposed rendered content as `dataType: html-string`; converting it back would be lossy (mermaid → SVG, highlighted code → spans). Solved by DL#261: `html-content` carries the source markdown.                                                                   |
| Previous draft: build-time HTML→markdown of `<main>`                                               | ❌ Rejected. The build stores no rendered HTML: `CacheEntry` is `slowViewState` + `carryForward` (`production-server/lib/types.ts:114`, ✅ verified). It would also miss fast-phase data.                                                                         |

**Null hypothesis (convert the HTML response).** Converting the SSR HTML string per request would need no
compiler work, but it runs a parser on every request, sees hydration markers and coordinates, and loses the
structure the compiler already has. The compiled target is cheaper per request and gets structure for free.

## Questions and Answers

**Q1. Where does the markdown come from?**
From the page template, rendered with the same ViewState as the HTML. One template, two server targets.

**Q2. Which part of the page goes into the markdown?**
The content landmarks (TL;DR 7). Site chrome (menu, header, footer) usually sits outside `<main>` and
would otherwise repeat in every page's markdown, which wastes agent context and dilutes the page content.
`<main>` is already the landmark the SEO and a11y validators ask for
(`seo-validator/lib/validators/seo-validator.ts:122/172-181`, `a11y-validator/lib/validators/a11y-validator.ts:43/81`),
so well-formed pages need no change.

`<article>` is self-contained content by definition, so it is included wherever it sits. `<aside>` is
ambiguous: it is editorial (related reading, glossary, author bio) or promotional (ads, sign-up, cross-sell),
and only the author knows which. So it must be marked; the default is include (losing content is worse than
an extra paragraph), with a warning until the author decides.

| Template element (outside `<main>`)                 | Markdown    | Validation                              |
| --------------------------------------------------- | ----------- | --------------------------------------- |
| `<main>`                                            | included    | —                                       |
| `<article>`                                         | included    | —                                       |
| `<aside jay-markdown="include">`                    | included    | —                                       |
| `<aside jay-markdown="exclude">`                    | not emitted | —                                       |
| `<aside>` (unmarked)                                | included    | warning: mark as `include` or `exclude` |
| any element with `jay-markdown="include"`           | included    | —                                       |
| anything else (`header`, `nav`, `footer`, wrappers) | not emitted | —                                       |

| Page                   | Markdown content                          | Validation                                 |
| ---------------------- | ----------------------------------------- | ------------------------------------------ |
| one `<main>`           | the selected landmarks, in document order | —                                          |
| no `<main>`            | the whole page (`exclude` marks honored)  | warning (existing rule, extended message)  |
| more than one `<main>` | as above, all of them                     | warning (HTML allows one visible `<main>`) |

Inside a selected subtree everything is rendered, including a `<header>`, `<nav>` or `<aside>` that is
part of the content (an article header, an in-page table of contents). `jay-markdown="exclude"` drops a
subtree anywhere, including inside `<main>`. Selection is by subtree: an `<article>` inside an excluded
`<aside>` is not emitted.

**Q3. What does each element become?**
Semantic elements map to markdown; layout elements pass their children through; non-content elements are
dropped.

| jay-html                                                                  | markdown                                                                                                 |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `h1`–`h6`                                                                 | `#`–`######`                                                                                             |
| `p`, `div`, `section`, `article`, `main`                                  | block, separated by a blank line (wrappers add nothing)                                                  |
| `a href`                                                                  | `[text](href)`                                                                                           |
| `img`                                                                     | `![alt](src)`                                                                                            |
| `ul`/`ol`/`li`                                                            | `-` / `1.` lists (nesting by indent)                                                                     |
| `strong`/`b`, `em`/`i`, `code`                                            | `**…**`, `*…*`, `` `…` ``                                                                                |
| `pre > code`                                                              | fenced block (language from `class="language-x"`)                                                        |
| `table`                                                                   | GFM table                                                                                                |
| `blockquote`, `hr`, `br`                                                  | `>`, `---`, line break                                                                                   |
| `nav`, `header`, `footer`, `aside` (inside a selected subtree)            | rendered like `section` (chrome is excluded by landmark selection, Q2, not by tag)                       |
| `script`, `style`, `svg`, `form`, `button`, `input`, `select`, `textarea` | dropped                                                                                                  |
| `if` / `forEach` / headless instances / async groups                      | same semantics as the server target; async groups render the resolved branch (buffered, no swap scripts) |

**Q4. Bot-UA sniffing (`agent-ua-markdown`)?**
No. It is a bonus check, User-Agent sniffing is spoofable and goes against the Accept-header contract,
and we already serve markdown when it is asked for.

**Q5. Why an attribute, and why only one?**
Null hypothesis: semantic tags alone. That works for `<main>`, `<article>` and chrome, but not for
`<aside>`, whose meaning (editorial vs promotional) is not in the tag. ARIA roles don't carry it either
(`role="complementary"` is just `<aside>`). So one attribute with two values, following the existing
`jay-*` attribute style (e.g. `jay-script="allow"`, DL#149). It is read by the markdown target only; the
element, hydrate and server targets strip it.

**Q6. Where can `<main>` be?**
Anywhere in the page's jay-html. Headfull components no longer exist as a separate mechanism: their
markup is copied into the page as regions (DL#196), so a layout's `<main>`, `<article>` or `<aside>` is
in the page source the compiler sees. Headless instances' inline templates are also inlined by the server
target (`jay-html-compiler-server.ts:242`). If `<main>` sits under an `if` that is false at request time,
the markdown body is empty except the frontmatter; the compiler warns when `<main>` is under `if` or
`forEach`.

## Design

### Request flow (production; dev mirrors it)

```mermaid
flowchart LR
  R[request] --> N{markdown?<br/>Accept or .md}
  N --> S[slow entry + fast phase<br/>fullViewState]
  S --> H[merged head tags]
  H -->|html| E[renderToStream]
  H -->|markdown| M[frontmatter + renderMarkdown]
```

Trace (prod, `GET /about` with `Accept: text/markdown`):

1. Route match on `/about` (for `/about.md`, strip `.md` first; `/index.md` → `/`).
2. `resolveEntry` → `renderFastChangingData` → `fullViewState` (`fetch-page-handler.ts:107-171`), unchanged.
3. Head tags merged as today (`:173-182`). The markdown branch reads `title`, `meta description` and
   `link canonical` from the merged tags for the frontmatter.
4. `artifacts.loadServerElement(route.markdownElementPath)` (same loader as `:199`), then
   `renderMarkdown(fullViewState, ctx)`.
5. Response: `200 text/markdown; charset=utf-8`, `Vary: Accept`, the `Link` header, the same
   `responseHeaders`/freshness headers as HTML (`:231-237`).

### Responses

| Request                                                                      | Response                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /x` with `Accept: text/markdown` preferred over html (q-values honored) | `200 text/markdown; charset=utf-8`, `Vary: Accept`                                                                                                                                                                                         |
| `GET /x` with `Accept: text/html` or `*/*`                                   | HTML (unchanged) + `Vary: Accept`                                                                                                                                                                                                          |
| `GET /x.md`, `GET /index.md`                                                 | `200 text/markdown` (a static `public/x.md` or a real route matching `/x.md` wins)                                                                                                                                                         |
| any page                                                                     | `Link: </x.md>; rel="alternate"; type="text/markdown"`, plus `</sitemap.xml>; rel="sitemap"` and `</llms.txt>; rel="describedby"; type="text/markdown"` when those files are generated; plus the same `<link rel="alternate">` in `<head>` |
| unknown path + markdown accepted                                             | `404 text/markdown`: the markdown element of the 404 error page, else `# Not found` + links to `/llms.txt` and `/sitemap.xml`                                                                                                              |

Markdown body:

```md
---
title: About Jay
description: …
canonical: https://jay-framework.dev/about
---

# About Jay

…
```

### `html-content` bindings (DL#261)

The server target emits `htmlOf(value)`; the markdown target emits `markdownOf(value)` as a block
(separated by blank lines). A docs page from the `markdown` plugin therefore returns its source markdown,
mermaid fences included. HTML-only content (e.g. CMS rich text) appears as a raw HTML block.

### Scope pre-mortem (what this does not handle)

- Interactive-only content (rendered only after hydration) is absent, exactly as in no-JS HTML. Accepted.
- Pages behind redirects or error outcomes follow the HTML behavior (redirect / error page). Accepted.
- Landmark selection inside `html-content` values: the value is emitted whole; `jay-markdown` marks are not
  read there.
- HTML-only `html-content` is not converted to markdown (DL#261). Accepted.
- ARIA landmark roles (`role="main"`, `role="complementary"`) on non-semantic elements are not treated as
  landmarks. Deferred; the validators already push the semantic elements.
- `react-target` pages are out of scope.
- The wix-deploy `build-entry.ts` handler (jay-framework/wix DL #61) needs the same branch; tracked there.

## Implementation Plan

1. **Compiler**: `generateMarkdownElementFile` in `compiler-jay-html/lib/jay-target/jay-html-compiler-markdown.ts`,
   sharing traversal helpers with the server target. Fixtures in
   `compiler-jay-html/test/fixtures/markdown-target/<case>/{page.jay-html,expected.md.ts}` for: each Q2
   row (`<article>` and marked/unmarked `<aside>` outside `<main>`, `include` on a footer block, `exclude`
   inside `<main>`, one / no / two `<main>`, `<main>` under `if`, `<main>` in a region and in a headless
   instance), each Q3 row, `forEach`, `if`, an async group, an `html-content` binding (with and without
   `markdown`). Element, hydrate and server target fixtures: `jay-markdown` is stripped from their output.
2. **Depends on DL#261** (`html-content`, `markdownOf`). Implement DL#261 first.
3. **Build**: compile the markdown element in `server-element-compile.ts` (routes and error pages); add
   `markdownElementPath` to the manifest types. Skip when `site.markdown: false`.
4. **Serve (prod)**: negotiation, `.md` suffix, `Vary`, `Link`, head `<link rel="alternate">`, markdown
   branch in `fetch-page-handler.ts`, markdown 404 in `render-error-page.ts`.
5. **Serve (dev)**: same in `dev-server.ts` via `generate-ssr-response.ts`; the markdown element compiles
   from the original jay-html and renders the merged slow+fast ViewState (TL;DR 6).
6. **Validation**: `jay-stack validate` compiles the markdown target and reports its validation errors
   like the server target (`stack-cli/lib/validate.ts:2317`), including the `<main>` under `if`/`forEach`
   warning (Q6). In the SEO validator: extend the missing-`<main>` warning (`seo-validator.ts:172-181`) to
   say the markdown twin will include the whole page, menu and footer included; add a multiple-`<main>`
   warning; add the unmarked-`<aside>`-outside-`<main>` warning ("mark it `jay-markdown="include"` for
   editorial content or `"exclude"` for promotional content"); error on any other `jay-markdown` value.
   The existing missing-`<h1>` check (`seo-validator.ts:157`) covers the markdown H1.
7. **Agent-kit**: document `<main>`/`<article>`/`<aside>` selection and `jay-markdown` in the designer
   guide (`stack-cli/agent-kit-template/designer/`), next to the SEO guidance.
8. **Live example**: run the website with the change; check `/`, a `/docs/*` page (`html-content` with
   source markdown) and a fast-phase page, and that none of them contains the site menu or footer.

## Verification

- `curl -H 'Accept: text/markdown' <site>/docs/x` returns markdown with the same data as the HTML.
- `curl <site>/docs/x.md` equals the negotiated response; `curl -I` shows `Vary: Accept` and `Link`.
- A docs page's markdown body is its source markdown (mermaid fences, no `<span>`/`<svg>`), in dev and prod.
- Unknown path with markdown accepted returns `404 text/markdown`.
- Two pages that share a layout produce markdown with no common menu/header/footer lines.
- A page with an editorial and a promotional `<aside>` outside `<main>`, marked accordingly, includes only
  the editorial one; unmarked, it includes both and `jay-stack validate` warns on each.
- The six ora checks above pass.

## Trade-offs

- One more compiled module per route (small; same lifecycle as the server element).
- Every page response gets `Vary: Accept`, which splits CDN cache entries by `Accept`.
- Markdown quality depends on semantic markup, which Jay's a11y validators already push.

## Implementation Results

Plan steps 1–7 are done. For step 8, the smoke-test example (dev and prod) stands in for the website, which
lives in another repository.

**What was built**

- **Compiler** (`compiler-jay-html/lib/jay-target/jay-html-compiler-markdown.ts`):
  - `generateMarkdownElementFile(jayFile)` emits `renderMarkdown(vs, md)`.
  - Landmarks are selected statically (`isSelectedLandmark`, `containsLandmark`, `hasMain`).
  - `if` and `forEach` become code. Headless instances use the server target's key computation. Async
    groups are awaited, emitting the resolved or rejected branch and never the loading one.
  - `html-content` emits `md.raw(markdownOf(…))`, and `pre` content is re-parsed.
  - `jay-markdown` is in `DIRECTIVE_ATTRIBUTES`, so the HTML targets strip it.
- **Runtime** (`ssr-runtime/lib/markdown.ts`): `MarkdownBuilder` (`open` / `close` / `text` / `raw`)
  builds a small tree, and its serializer writes CommonMark/GFM. Also exported: `renderMarkdownBody` and
  `RenderMarkdown`.
- **Negotiation** (`stack-server-runtime/lib/markdown-negotiation.ts`, shared by prod, the fetch handler and
  dev):
  - `prefersMarkdown`: an explicit `text/markdown` with q ≥ the best HTML type. `*/*` and `text/*` do not
    count.
  - `stripMarkdownSuffix`, `markdownUrlFor`, `pageLinkHeader`, `varyOnAccept`, `markdownAlternateTag`.
  - `frontmatterFromHeadTags` (title, description, canonical), `markdownFrontmatter`,
    `fallbackNotFoundMarkdown`.
- **Build:** `server-element-compile.ts` compiles `route.markdown-element.js` beside the server element (a
  second Vite input). It sets `markdownElementPath` on routes and error pages, unless `site.markdown: false`.
- **Prod:**
  - `resolvePageRequest` tries the request path first, so a real route or instance at `/x.md` wins. On
    `notFound` it tries the stripped path.
  - `fetchPageRequest` gets `format` and `discovery` options. The markdown branch forks after the head tags
    are merged.
  - `renderErrorPage` renders the error page's markdown element, else the `# Not found` fallback.
  - Wired into `main-server.ts` and `jay-fetch-handler`. `detectDiscoveryLinks` checks `frontendDir` for
    `sitemap.xml` and `llms.txt` at startup.
- **Dev:**
  - `generateSSRPageMarkdown` compiles and caches the markdown element from the original jay-html, with
    the same invalidation as the server element.
  - `sendResponse` branches on negotiation.
  - `markdownTwinRewrite` is mounted by stack-cli before the page router. It rewrites `/x.md` → `/x` unless a
    static route's path is the `.md` path.
  - The error fallback (`sendFallbackError`) answers in markdown when markdown was negotiated.
- **Validation:**
  - `jay-stack validate` compiles the markdown target (`[Markdown] …`).
  - The SEO validator extends the missing-`<main>` message and adds multiple-`<main>`, `<main>` under
    `if`/`forEach` and unmarked-`<aside>` warnings, plus an error for an invalid `jay-markdown` value.
- **Agent-kit:** `designer/markdown.md`, listed in the designer `INSTRUCTIONS.md`.

**Tests**

- compiler-jay-html `generate-markdown-element.test.ts`: 12/12. It covers 11 fixtures under
  `test/fixtures/markdown-target/`: `main-only`, `landmarks-outside-main` (article, include/exclude/unmarked
  aside, include on a footer block, an article inside an excluded aside), `exclude-inside-main`, `no-main`,
  `two-mains`, `main-in-headless-instance`, `main-under-if`, `semantic-elements`, `control-flow` (+ the
  generated module), `html-content` (with and without `markdown`), and `async-group`. The strip fixture
  `basics/jay-markdown-stripped` covers the element, hydrate and server targets.
- ssr-runtime `markdown.test.ts`: 36 tests in the package, all passing.
- stack-server-runtime `markdown-negotiation.test.ts`: 28/28.
- production-server: 140/140, including `markdown.test.ts` (`.md` resolution, real-route-wins, markdown 404,
  opt-out) and 3 markdown cases in `fetch-page-handler.test.ts` (frontmatter, its own ETag, Vary, Link,
  head alternate tag).
- seo-validator: 84/84 (6 new).
- Smoke test: 138/138, with 6 new markdown-twin tests in both dev and prod. They cover negotiation, `/x.md`,
  `/index.md` with frontmatter, Link/Vary and the head tag, the markdown-pages source markdown, and the
  markdown 404 from the designed 404 page.

**Deviations**

1. **Builder and serializer are split between compiler and runtime.** The compiled module calls a
   `MarkdownBuilder` (`renderMarkdown(vs, md)`, not `ctx`). The compiler decides _what_ is emitted, and
   ssr-runtime decides _how_ it is written. This keeps markdown escaping and list/table layout in one
   tested place instead of in generated code.
2. **Fixtures are `expected.md` + `view-state.json`**, not `expected.md.ts`. The test compiles and runs the
   generated module and compares the markdown it writes. One fixture (`control-flow`) also pins the
   generated module.
3. **The markdown module is untyped** (`vs: any`). It has no ViewState type import, because the module only
   reads.
4. **The `<main>` under `if`/`forEach` warning lives in the SEO validator**, not the compiler. Compiler
   validations are errors that fail the build (`checkValidationErrors`).
5. **The markdown response gets its own ETag** (`"…-md"`). It is the same data but different bytes, and the
   response varies on `Accept`.
6. **Dev `.md` routing:** dev routes run their handler directly, so a dynamic route (`/markdown/[slug]`)
   would take `hello.md` as a slug and 404. Dev therefore rewrites `.md` before routing and leaves alone only
   a static route at that exact path. Prod gets the same outcome by falling through `notFound`.
7. **`Link` lists discovery files only when they exist.** Prod checks `frontendDir`. Dev lists `sitemap.xml`
   (real or placeholder) always, and `llms.txt` when `public/llms.txt` exists. Error pages get `Vary` but no
   `Link` or alternate tag, since an error has no twin.
8. **`createJayFetchHandler` now renders the 404 error page** for unmatched paths (it used to send plain
   `Not Found`), so that it can answer in markdown. This matches `jay-stack serve`.
9. **Not covered:** dev `disableSSR` pages and frozen pages (`_jay_freeze`) serve HTML only. A dev markdown
   compile failure logs a warning and serves HTML, mirroring the SSR fallback. The wix-deploy
   `build-entry.ts` branch is tracked in that repository, as planned.

### Rebase onto DL#260 (head defaults)

- The markdown frontmatter is built from the head tags **after** DL#260's `fillDefaultHeadTags`, in both prod (`fetch-page-handler.ts`) and dev (`generateSSRPageMarkdown` takes the same `headDefaults`), so a site with `baseUrl` gets the default `canonical` in its frontmatter.
- Dev currently never fills these defaults: `dev-server.ts` `defaults()` drops `options.site` (a DL#260 bug, filed separately). The smoke twin tests compare the body without frontmatter; `/index.md` still covers the frontmatter.
- The `<link rel="alternate">` tag lands before the og defaults in dev and after them in prod; order is not significant.
- Fixed: `defaults()` now passes `site` through, so dev fills the DL#260 defaults too, and the smoke twin tests compare the full body, frontmatter included, in both dev and prod.

### Streaming (review feedback)

**Problem.** `MarkdownBuilder` kept the whole page as a tree under `root` and rendered it at the end, so a large page (for example a design log on the website, served through `html-content`) was held in memory several times over: the tree, the rendered string and the response body. The HTML SSR streams (`fetch-page-handler.ts`, `renderToStream`); the markdown did not.

**Decisions (from review):**

- Stream when a top-level node closes. For now, nothing finer-grained than that.
- Async values: wait in place. There is no out-of-order swap as in the HTML, because the markdown has no loading state.
- Render error: append it at the end of the markdown, as `> **Error:** <message>`. The status stays as already sent.

**Design.**

- "Top level" means the root **or a pass-through container**. A pass-through is any block element that is not atomic: `main`, `article`, `section`, `div`, `header`, `aside`, …. Without that, `<main>`, the root's only child on a landmark page, would hold the whole page.
- Atomic blocks are `h1`–`h6`, `p`, `hr`, `ul`/`ol`, `pre`, `blockquote` and `table`. Their markdown depends on all their children, so each is buffered until its outermost `close` and then written whole.
- The builder counts the open non-pass-through elements (`buffering`). While the count is 0, content is written as it closes:
  - A block that closes is written.
  - A block that opens first writes the run of inline nodes before it, as that run's paragraph.
  - `raw()` (`markdownOf(html-content)`) is written immediately.
- Written nodes are released, so memory holds only the open path, the block being built and any pending inline run.
- Separators are written before a block, never after (`\n\n` once a block has been written, `\n` at `end()`). An empty block therefore writes nothing, with no look-ahead.
- The output is byte-identical to the tree renderer: the same `blocks` / `blockNode` functions are applied, one block at a time.
- API changes:
  - `new MarkdownBuilder(write?)` streams to `write`, or collects for `toString()` when `write` is omitted.
  - New `renderMarkdownToStream(render, vs, write)`. It catches a render error, calls `md.error(err)`, which closes what is open and appends the error, then `end()`, and returns the error for the caller to log.
  - `renderMarkdownBody` collects the stream.
  - The compiled `renderMarkdown` is unchanged.
- Production: the markdown response is a `ReadableStream` (frontmatter, then the blocks). Dev and the error pages still buffer (`renderMarkdownBody`), as dev's HTML does.
- Behavior change: a render error no longer makes dev fall back to HTML. It is appended to the markdown, and only a compile error still falls back.

**Results.**

- The existing builder tests (36) and all 11 compiler fixtures pass unchanged; the output is identical.
- New ssr-runtime tests:
  - a block is written at its close through pass-through containers
  - a list is buffered until its outermost close
  - an inline run is written as a paragraph when a block opens
  - `raw` is written immediately
  - an async value is awaited after earlier blocks are written
  - an error is appended after closing what is open
- New production test: a streamed `Response` with the error appended, status 200.

### Field finding: the jay-framework.dev home page (CSS-driven markup)

The home page's markdown twin came out garbled. It was not a builder bug: the page puts meaning in CSS, which the markdown target never reads.

| HTML shows    | Comes from                                                 | Markdown got                              |
| ------------- | ---------------------------------------------------------- | ----------------------------------------- |
| Separate tabs | touching `<label>`s spaced by `display: flex`              | `ContractJay HTMLTypesComponent`          |
| Code lines    | one `<div class="code-line">` per line, `white-space: pre` | one paragraph per line, `-` / `<` escaped |
| Indentation   | `&nbsp;` runs                                              | trimmed                                   |
| `{` `}`       | `.cb::before { content: '{' }`                             | missing                                   |

**Decisions.**

- **No space between touching inline elements.** Touching inline elements are often intended (`H<sub>2</sub>O`, `<a>Jay</a>'s`); a browser with CSS off also shows `ContractJay HTML`.
- **No validation rule** for labels of radio/checkbox inputs: it would flag every radio and checkbox control regardless of use. Rejected as too aggressive.
- **Guides, framed as accessibility, not markdown.** The tabs were copied from ui-kit `tabs.md`, which also had a keyboard bug: `hidden` radios are `display: none`, so the tabs could not be switched from the keyboard.
  - ui-kit `agent-kit/designer/tabs.md`: a native radio group (`<fieldset>` + `<legend>`, inputs inside their labels, hidden with `.visually-hidden`), panels shown with `.tabs:has(…:checked)`, each panel a `<section aria-labelledby>` with its own heading, the tab bar `jay-markdown="exclude"`. Dropped the `role="tab"` advice: a label is not focusable, so it cannot be a tab.
  - a11y-validator `a11y-patterns.md` (Checkbox and Radio): a radio/checkbox that drives CSS must stay focusable — `.visually-hidden`, never `hidden` / `display: none`.
  - `examples/jay-stack/fake-shop/agent-kit` (generated copy): synced `tabs.md` and its `INSTRUCTIONS.md` row.

**Open — needs its own DL.** The code panels cannot be rewritten as `<pre><code>` today. Probe (one `<pre>` with indentation and `&#123;`/`&#125;`, compiled per target):

| Target   | Result                                                                                       |
| -------- | -------------------------------------------------------------------------------------------- |
| markdown | ✓ newlines, indentation and literal braces kept                                              |
| server   | ✗ whitespace collapsed (`expression-parser.pegjs:436` `template` joins words with one space) |
| element  | ✗ compile error: `&#123;` is decoded to `{` and parsed as a binding                          |
