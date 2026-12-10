# Design Log #261 — `html-content`: a Multi-Format Content Type Replacing `html-string`

**Status: [Implemented]**. Enables [DL#257](257%20-%20markdown%20representations%20of%20pages.md) (markdown
target). Touches [DL#242](242%20-%20html-string%20xss%20sanitization.md) (html-safety) and
[DL#144](144%20-%20per-route%20server%20elements.md) (per-route compilation).

## Decisions for the Implementer (TL;DR)

1. **Breaking rename: contract `dataType: html-string` → `html-content`.** `html-string` is removed, not
   aliased. The only external consumer is the jay website; it renames the type in its contracts (if any)
   and changes nothing else (TL;DR 2).
2. **Value type** (TS name `HtmlContent`, exported from `@jay-framework/runtime`):
   ```ts
   export type HtmlContent = string | { html: string; markdown?: string; text?: string };
   ```
   `html` is required, `markdown` and `text` are optional. A plain string means `{ html: string }`, so every
   existing producer keeps working unchanged.
3. **Each target reads its own format, at the existing html-string emit sites:**

   | Target            | Reads                                    | Where                                                                 |
   | ----------------- | ---------------------------------------- | --------------------------------------------------------------------- |
   | element / hydrate | `htmlOf(v)`                              | runtime `applyHtmlContent` (`runtime/runtime/lib/element.ts:647-665`) |
   | server            | `htmlOf(v)`                              | `jay-html-compiler-server.ts:943-944` (today `String(…)`)             |
   | markdown (DL#257) | `markdownOf(v)` = `v.markdown ?? v.html` | new markdown target                                                   |
   | dev slow render   | `htmlOf(v)`                              | `slow-render-transform.ts:249` (today `String(value)`)                |

   **No HTML→markdown converter.** When `markdown` is missing, the markdown target emits the HTML as is
   (CommonMark allows raw HTML blocks).

4. **The client gets only the HTML.** The server sends `html-content` fields to `init()` as their plain
   `html` string. The compiler knows which ViewState paths are `html-content`, so the route server element
   exports a generated `toClientViewState(vs)` used for the slow and fast payloads
   (`fetch-page-handler.ts:288-290`, dev `generate-ssr-response.ts` `generateHydrationScript`).
5. **`text` is part of the type now, with no consumer in this DL.** Candidates later: `og:description`
   defaults (DL#260), search snippets.
6. **Name clash:** the runtime already has an internal `HtmlContent<ViewState>` (the `dh()` child
   descriptor, `element.ts:636-645`). Rename the internal one to `HtmlChild`; the public name belongs to the
   data type.
7. **The markdown plugin fills `markdown`** with the body it already has: `markdown-pages.ts:117-130`
   produces `{ html, markdown: body }`; same for `markdown-content` and `markdown-live`.

## Background

`html-string` is a contract type marking a string as trusted markup (DL#242). In the compiler it is
`JayHtmlString = new JayAtomicType('string')` (`compiler-shared/lib/jay-type.ts:29,38,230`), detected by
`isHtmlStringType` at:

- `jay-html-compiler-shared.ts:70-80` (`findHtmlStringBindings`, used by all three targets);
- `slow-render-transform.ts:249` (dev slow render inlines it raw);
- `stack-cli/lib/validate-html-safety.ts:276` (DL#242 rules);
- `plugins/data-files/lib/generate-schema.ts:10` (infers it from values starting with `<`).

## Problem

DL#257 adds a markdown representation of each page. Content that starts as markdown (the `markdown`
plugin, `dataType: html-string` in `markdown-pages`/`-content`/`-live` contracts) is rendered to HTML in the
slow phase, and the markdown target would have to convert it back. That round trip is lossy: mermaid
blocks become SVG (which the markdown target drops), highlighted code becomes `<span>` soup. The source
markdown is right there in the plugin.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                                        | Solves / constrains                                                                                                                                               |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Per-route compilation from the original jay-html (DL#144, ✅ "Implementation Status — Complete") | In production, `{content}` stays a binding in every target, so each target can pick a format at its emit site.                                                    |
| `html-string` emit sites (above)                                                                 | Already special-cased in every target (sole-child rule, `dh()`, raw server output). The change is local to them.                                                  |
| `fullSlowViewState` sent to the client (`fetch-page-handler.ts:288-289`)                         | Slow content already ships twice (SSR HTML + JSON). Adding markdown to ViewState without projection would ship it a third time → TL;DR 4.                         |
| Dev `slowRenderTransform` (DL#144 Phase 4)                                                       | Still bakes slow values into the dev template. HTML targets are fine with `htmlOf`; the dev markdown target compiles from the original template instead (DL#257). |

**Options considered** (discussion 2026-12-07):

| Option                                                                  | Verdict                                                                                                                          |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| A. Markdown target converts HTML back                                   | ❌ Lossy; a converter to maintain.                                                                                               |
| B. Sibling `markdown-string` tag + a contract link from `content` to it | ❌ Needs two new mechanisms (tag link, server-only tags to keep it off the client); authors keep two tags in sync.               |
| C. One type carrying several formats                                    | ✅ The type carries the formats; the compiler knows the type, so per-target selection and client projection need no new concept. |
| D. Markdown only; HTML targets convert at render time                   | ❌ Moves highlighting and mermaid from the slow phase to every request.                                                          |

## Design

### Runtime helpers (`@jay-framework/runtime`, re-exported by `ssr-runtime`)

```ts
export type HtmlContent = string | { html: string; markdown?: string; text?: string };
export const htmlOf = (v: HtmlContent | undefined): string =>
  v == null ? '' : typeof v === 'string' ? v : v.html;
export const markdownOf = (v: HtmlContent | undefined): string =>
  v == null ? '' : typeof v === 'string' ? v : (v.markdown ?? v.html);
```

`applyHtmlContent` compares `htmlOf(newValue)` with the previous HTML string, not the values: a producer
that rebuilds the object on each update must not reset `innerHTML` when the HTML is unchanged.

### Compiler

- `jay-type.ts`: `JayHtmlContent` replaces `JayHtmlString` in `typesMap` under `'html-content'`;
  `isHtmlContentType` replaces `isHtmlStringType`. Its printed TS type is `HtmlContent`, imported from
  `@jay-framework/runtime` in generated type files. ⚠️ Assumed: generated contract/element type files can
  take this import the way they take other runtime types; verify in the type generator before implementing.
- `findHtmlStringBindings` → `findHtmlContentBindings`; sole-child rule and messages unchanged apart from
  the name.
- Server target: `String(x)` → `htmlOf(x)` (import from `ssr-runtime`).
- Generated `toClientViewState(vs)` in the route server element: walks only the `html-content` paths
  (including inside `forEach` items and `__headlessInstances` by contract) and replaces each value with
  `htmlOf(value)`. Routes with no `html-content` export an identity function.

### Producers

```ts
// markdown-pages.ts (today: content: html)
return { ..., content: { html, markdown: body } };
```

Mermaid stays a fenced ` ```mermaid ` block in the markdown, which agents read better than SVG.

### Validation and docs

- DL#242 rules (`validate-html-safety.ts`) and `data-files` inference switch to `html-content`.
- A contract with `dataType: html-string` fails parsing with "renamed to `html-content` (DL#261)".
- Docs and agent-kit: `docs/core/contract-files.md`, `agent-kit-template/{contracts/syntax.md,
contracts/examples/product-page.md, developer/html-safety.md, developer/INSTRUCTIONS.md,
designer/validation-guide.md, devops/source-editing.md, plugin/contracts-guide.md}`,
  `plugins/data-files/agent-kit/designer/data-files-usage.md`. Document the formats, when to fill
  `markdown` (content authored as markdown), and that a plain string is fine.

### Scope pre-mortem

- No HTML→markdown conversion anywhere (TL;DR 3). HTML-only content (CMS rich text) appears in the
  markdown as raw HTML. Accepted.
- `text` has no consumer yet (TL;DR 5).
- `deepMergeViewStates` and json-patch see an `html-content` object as a nested object. ⚠️ Assumed harmless
  (it is a leaf produced by one phase); covered by a merge test.
- Sandboxed (`secure`) components pass ViewState through `serialization`; the object form crosses as plain
  JSON. No change expected; covered by an existing-test run.

## Implementation Plan

1. Runtime: `HtmlContent` type, `htmlOf`/`markdownOf`, rename internal descriptor to `HtmlChild`,
   `applyHtmlContent` compares HTML strings. Tests: string and object values, unchanged-HTML update.
2. Compiler: type registry, `isHtmlContentType`, rename `findHtmlStringBindings`, server `htmlOf`, slow
   render `htmlOf`, `toClientViewState` generation, parse error for `html-string`. Rename fixtures
   `test/fixtures/basics/html-string-binding` → `html-content-binding` and add an object-value case and a
   `toClientViewState` fixture (nested `forEach`, headless instance).
3. Serve: prod `fetch-page-handler.ts` and dev hydration script use `toClientViewState`.
4. Validators + `data-files` inference.
5. `markdown` plugin: three contracts to `html-content`; components return `{ html, markdown }`.
6. Docs + agent-kit (list above).
7. Website: rename in its contracts; verify `/docs/*` HTML is unchanged and the init payload contains no
   markdown.

## Verification

- `yarn confirm` passes after the rename (no `html-string` left outside this DL and DL#242).
- A docs page renders identical HTML before and after; its inline `init()` JSON has the same size as before
  (markdown not shipped).
- With DL#257: `curl -H 'Accept: text/markdown'` on a docs page returns the source markdown, including
  mermaid fences.

## Trade-offs

- Breaking type rename, for one external consumer.
- Content authored as markdown is held twice on the server (HTML + markdown) in the slow cache.
- `toClientViewState` is one more generated function per route.

## Implementation Results

Implemented with DL#257, on the same branch. Plan steps 1–6 are done. Step 7 (the website) is in another
repository and is not done here.

**What was built**

- Runtime: `runtime/lib/html-content.ts` (`HtmlContent`, `htmlOf`, `markdownOf`). The internal descriptor
  is renamed `HtmlChild` / `isHtmlChild`. `applyHtmlContent` compares `htmlOf(...)` strings.
  `ssr-runtime` re-exports `htmlOf`, `markdownOf` and `HtmlContent`, which adds a new dependency on
  `@jay-framework/runtime`.
- Compiler: `JayHtmlContent`, `isHtmlContentType`, `typeUsesHtmlContent`, and `findHtmlContentBindings`.
  `Import.htmlContent` is added to every target whose types use `html-content`. The server target and the
  slow render emit `htmlOf(...)`. `html-string` in a contract or in inline data fails with
  `… was renamed to [html-content] (DL#261)`.
- `toClientViewState`: `jay-target/client-view-state-projection.ts` generates named `projectN(v)`
  functions per path, covering page paths, `forEach`, and `__headlessInstances` keys (static and
  `forEach`-suffixed keys). Prod (`fetch-page-handler.ts`, `render-error-page.ts`) and dev
  (`generate-ssr-response.ts`) apply it to the slow and fast `init()` payloads.
- The markdown plugin returns `{ html, markdown: body }` from `markdown-pages`, and from the fast phase of
  `markdown-content` and `markdown-live`. `data-files` infers `html-content`.
- Docs and agent-kit were renamed, and a "comes in two forms" section was added to `contracts/syntax.md`,
  `plugin/contracts-guide.md` and `developer/html-safety.md`.

**Tests**

- runtime `html-content.test.ts`: 8/8.
- view-state-merge: 24/24, including the object-merge case. ✅ The ⚠️ assumption above holds: an
  `html-content` object merges as a leaf.
- compiler-jay-html jay-target: 417 passed, 1 expected fail. This includes the renamed `html-content-binding`
  fixtures, the new `html-content-slow-binding`, `slow-html-content-object`,
  `page-with-html-content-projection` (nested `forEach` + headless instance) and
  `client-view-state-projection.test.ts`.
- Smoke test `/html-content` (dev + prod): the object value renders its HTML, and the page carries no
  markdown (`not.toMatch(/This should be bold\*\*/)`).

**Deviations**

1. **No identity `toClientViewState`.** A route with no `html-content` exports none, and callers use
   `serverElement.toClientViewState ?? (vs => vs)`. This means no generated code for the common case.
2. **Validation codes renamed too:** `HTML-STRING-TRUST` → `HTML-CONTENT-TRUST`, and `allow-html-string` →
   `allow-html-content`, keeping the codes in step with the type (no backward compatibility, per
   CLAUDE.md).
3. **Fixed two existing bugs met on the way:**
   - A slow-phase `html-content` on a page with interactive bindings failed to compile in the server target.
     Html-content now emits `w(htmlOf(…))` whatever its phase.
   - An `html-content` sole child of a `forEach` item was escaped (server) or rendered with `dt` (hydrate
     create callbacks of `forEach` and `if`). Both now go through `tryRenderHtmlContentChild`.
4. **Client-only dev pages** (`disableSSR`) still send the full objects to the client. That path has no
   server element, so it has no `toClientViewState`. Accepted, since it is dev only.
5. **`markdown-live` client re-render** stays a plain HTML string. The client never needs `markdown`.
