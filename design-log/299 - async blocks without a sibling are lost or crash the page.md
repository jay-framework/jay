# 299 - async blocks without a sibling are lost or crash the page

**Status: [Implemented]** — 2026-12-28. Follow-up of DL#119 and DL#244 (Q6 left this case to its own DL).

## Decisions for the Implementer (TL;DR)

Q1–Q4 approved by the user on 2026-12-29. Decision 5 changed during implementation: see Deviations 1 and 2.

1. **Every async group gets one placeholder.** Without a `when-loading` element, the server writes `<template jay-async="p:pending"></template>` where the first `when-*` element of the group stands. The existing swap script then finds it.
2. **Every outcome gets a template.** The server compiler always emits both `resolved` and `rejected`. A missing one returns `<template></template>`, so the placeholder is replaced by an empty, invisible node.
3. **Hydrate emits one `STATIC` per group**, at the same position as the placeholder. Server and hydrate use one shared helper to find that position.
4. **The swap script embeds its HTML with `JSON.stringify`** plus `<` escaping, not by hand-escaping quotes.
5. **No new syntax, no runtime change, no change in the three `onAsync` consumers.**

## Background

`when-loading`, `when-resolved` and `when-rejected` show the states of an async property. The client (element target) treats each block on its own: `pending` hides when the promise settles, `resolved` and `rejected` appear when they apply (✅ `runtime/lib/element.ts:373-403`). `docs/core/jay-html.md:1236-1280` also presents the three as separate blocks and does not say that one needs another.

## Problem

The server target works only when a group has all the siblings it expects. Measured on 2026-12-28 by compiling templates, running `renderToStream`, and executing the swap scripts in jsdom. The compiler build was `fb4b43325`; its async code is the same as in `origin/main` `703c137f4` (✅ `git diff`).

| Template                                                       | Result today                                                             |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `when-loading` + `when-resolved`, promise resolves             | ✅ content shown                                                         |
| **A.** `when-resolved` only                                    | ❌ content missing, no validation message                                |
| **A.** `when-rejected` only, or no `when-loading`, rejects     | ❌ error block missing                                                   |
| **B.** `when-loading` + `when-resolved`, promise rejects       | ❌ production throws `rejected is not a function`; dev keeps "Loading"   |
| **B.** `when-loading` and `when-resolved` in different parents | ❌ production throws `resolved is not a function`; dev loses the content |
| **C.** resolved HTML contains a newline                        | ❌ swap script is a syntax error; "Loading" stays                        |

**A. Content is lost.**

- ✅ The server skips resolved and rejected elements and handles a group only at its `when-loading` element (`jay-html-compiler-server.ts`, child loop of `renderServerElementContent`).
- ✅ Hydrate emits nothing for async elements (`jay-html-compiler-hydrate.ts:580`), so the client does not add the content later.

**B. A rejected promise breaks the production page.**

- ✅ `fetch-page-handler.ts:356-364` calls `templates.rejected(err)` without checking that it exists, although the type marks it optional (`server-render-context.ts`). `render-error-page.ts:198` does the same. Dev checks (`generate-ssr-response.ts:164-185`), so this does not show up in development.
- ✅ The call is awaited inside the stream's `start`, which has no `try` (`fetch-page-handler.ts:324-403`). The hydration script and `</html>` are written after that point.
- ⚠️ So one failed request leaves a truncated page with no interactivity. Inferred from the code; not yet run on a production server.

**C. A newline breaks the swap.** ✅ `asyncSwapScript` escapes only `\` and `'` (`ssr-runtime/lib/async-swap-script.ts:9`). A line break inside a JS string literal is a syntax error. Any multi-line text value triggers it. ⚠️ `</script>` inside an html-content value would end the script early; not yet run.

## Prior Art / Adjacent Mechanisms

| Mechanism                                  | Relation                                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| DL#119 swap script                         | Reused as is: it replaces one placeholder element with one element.                               |
| DL#244 P2, `renderAsyncGroupPosition`      | One `STATIC` per group with `when-loading`. Extended to every group.                              |
| DL#244 Q6 and pre-mortem                   | Names case A and defers it to its own DL. This is that DL.                                        |
| `<!--jc:…-->` coordinate comments (DL#243) | Considered as the placeholder. The swap script uses `querySelector`, which cannot find a comment. |
| Markdown target                            | ✅ Already renders a group without `when-loading`. Not changed.                                   |
| DL#276 draft (local, unmerged)             | Found case A. Its own rule (`when-resolved` in `<main>`) is separate.                             |

## Questions and Answers

**Q1. Fix the rendering, or report a validation error?**
A: Fix the rendering (approved).

The project order is validation first. Proposal: fix the rendering.

- An error would forbid a template that the client and markdown targets render and the docs show.
- The workaround it asks for is an empty `<div when-loading="x"></div>`, which is what the compiler can write itself.
- Case B depends on whether a promise rejects. Validation could only require `when-rejected` everywhere.

**Q2. Include case C?**
A: Yes (approved).

Proposal: yes. It is the same path and the same symptom, and case A's fix sends more content through this script.

**Q3. Two `when-resolved` siblings for one property?**
A: A compile error (approved).

Today the last one wins and the first is lost without a message (✅ probed). Proposal: a compile error in the server target asking to wrap both in one element. The alternative is to defer it.

**Q4. Should a rejection without `when-rejected` be logged on the server?**
A: Not in this DL (approved); kept in the ideas backlog.

Proposal: not in this DL. The page would simply show nothing in that place, as the client does. The client does log it (`ASYNC_ERROR`), so a server log is a reasonable follow-up.

**Q5. Why `<template>` and not `<div>`?**
A: It is not displayed and is allowed inside `<ul>`, `<table>` and `<p>`. ✅ Probed: a `<template>` placeholder swaps correctly inside `<ul>` and `<p>`; a `<div>` placeholder splits the `<p>`.

**Q6. Do several groups for one property still match their own placeholders?**
A: Yes. Each script takes the first remaining `p:pending` placeholder, and scripts are written in document order. This holds only if every group swaps, which TL;DR 2 guarantees. ✅ Probed with a loading-only group followed by a resolved-only group.

## Design

**Shared helper** in `jay-html-helpers.ts`:

```ts
/** The when-* element whose position the group's placeholder takes: when-loading, else the first one. */
export function asyncGroupAnchor(siblings: Node[], propertyName: string): HTMLElement;
```

**Server** (`jay-html-compiler-server.ts`): in the child loop, render the group when the child is its anchor and skip its other elements. `renderServerAsyncGroup` writes the `<template>` placeholder when there is no loading element, and always emits both templates:

```ts
w('<template jay-async="message:pending"></template>');
onAsync(vs.message, 'message', {
  resolved: (vs1) => '<p>' + escapeHtml(String(vs1)) + '</p>',
  rejected: () => '<template></template>',
});
```

**Hydrate** (`jay-html-compiler-hydrate.ts`): `renderAsyncGroupPosition` receives the siblings and returns `STATIC` for the anchor, nothing for the rest. `adoptDynamicElement` gives leftover DOM nodes to `STATIC` entries in order (✅ `hydrate.ts`, pass 2). One placeholder node, before or after the swap, therefore matches one entry.

**Swap script** (`async-swap-script.ts`):

```ts
const literal = JSON.stringify(html).replace(/</g, '\\u003c');
```

### One change, traced

`<div><h1>{title}</h1><p when-resolved="message">{.}</p></div>`:

1. Server writes `<h1>`, then the `<template>` placeholder, then calls `onAsync`.
2. The consumer awaits the promise and writes `asyncSwapScript('message', '<p>…</p>')` after the target.
3. The browser runs the script and `<p>` replaces the placeholder.
4. Hydration sees one node for the group's one `STATIC`.

## Verification Criteria

1. Every row of the Problem table shows the right content, or nothing where no block applies, with dev and production output equal.
2. A production request whose promise rejects without `when-rejected` returns a complete page that hydrates.
3. No hydration warning when a group without `when-loading` stands next to an interactive `if` and dynamic text.
4. Resolved values containing a newline, quotes, a backslash and `</script>` render unchanged.
5. Existing async fixtures change only by the added empty template.

## Scope pre-mortem (not handled)

- **`when-*` directly inside a `forEach` item or a headless instance.** The server renders those children one by one, without groups (`jay-html-compiler-server.ts:235`, `:367`). ♻️ DL#244 deviation 3 describes the `forEach` case as broken; ⚠️ the headless case is assumed from the code. Needs its own DL.
- **`<tr when-resolved>`.** The script parses HTML inside a `<div>`, which drops table rows. Existing limitation.
- **Resolved content stays static after hydration** (DL#119 limitation).
- **Frozen mode** does not support async content; the placeholder is invisible there.
- **Crawlers without JavaScript** still do not see resolved content (DL#276 draft).

## Implementation Plan

1. Settle Q1–Q4. Run the ⚠️ claims of B and C against a production server.
2. Failing tests first:
   - compiler fixtures for server and hydrate: `async/resolved-only`, `async/rejected-only`, `async/split-parents`, and `async/resolved-only-among-dynamic`;
   - `ssr-runtime` tests for the swap script (Verification 4);
   - dev-server hydration fixture `11h-async-no-loading`;
   - a production-server test for Verification 2.
3. Shared helper, server, hydrate.
4. Swap script.
5. Duplicate-sibling validation, if Q3 is approved.
6. Add a group without `when-loading` to the smoke-test page `/async-data/`; run in dev and production.
7. Docs: `docs/core/jay-html.md` says each block is optional and what shows without it. Changelogs and `design-log/index.md`.

## Examples

✅ Works after this change:

```html
<p when-resolved="message">{.}</p>
```

❌ Compile error, if Q3 is approved:

```html
<h2 when-resolved="user">{name}</h2>
<p when-resolved="user">{email}</p>
```

✅ Instead:

```html
<div when-resolved="user">
  <h2>{name}</h2>
  <p>{email}</p>
</div>
```

## Trade-offs

- **An extra empty node** stays in the DOM when nothing applies. It can affect `:last-child` and similar selectors.
- **The fix is in the compiler, not in the `onAsync` consumers.** One place instead of three, but already-built production sites need a rebuild.
- **Generated server code grows** by one line per group without `when-rejected`.

## Implementation Results

### Claims checked first (2026-12-29, `origin/main` `003e4da99`)

- ✅ **B on a real production server** (`jay-stack-cli build` + `serve`, smoke-test page): with a promise that rejects after 50 ms, the response stopped after the first chunk and the connection stayed open until curl timed out at 5 s. The server logged `templates.resolved is not a function`.
- ❌ **D, new and worse: the server process ends.** A promise that rejects _before_ the template is rendered has no handler yet. Node treats it as an unhandled rejection and exits, so every page goes down. `when-rejected` does not help. ✅ Reproduced: the next request to another page was refused.
- ✅ **`</script>` in the resolved HTML** ends the swap script early (unit test).

### Files

- `compiler-jay-html/lib/jay-target/jay-html-helpers.ts`: `collectAsyncGroups`, moved from the server target; it now also gives the group's `anchor` and `duplicates`.
- `jay-html-compiler-server.ts`: one placeholder per group, both templates always emitted, the duplicate-block error, reported to the DL#296 collector.
- `jay-html-compiler-hydrate.ts`: one `STATIC` at the anchor of every group.
- `ssr-runtime/lib/async-swap-script.ts`: `JSON.stringify` with `<` escaped.
- `stack-server-runtime/lib/observe-rejections.ts`, called from `fast-changing-runner.ts` (case D).
- `stack-server-build/lib/generate-client-script.ts`: the rebuilt rejected promise is handled.

### Tests

- `test:changed` (7 packages): 2978 passed, 0 failed. It includes `compiler-jay-html` 988, the hydration suite with the new fixture `11h-async-optional-blocks`, and the smoke test on dev and production servers.
- `build:check-types:changed`, `check:package-metadata`, `check:externals`: no errors.
- The new swap-script, hydration and rejection tests failed before the fix.
- Browser tests ran in the installed Google Chrome, because Playwright's Chromium was not installed. Its extra `/favicon.ico` 404 was filtered out. CI runs the standard browser.

### Deviations

1. **Case D was not in the design.** Verification 2 (a rejected promise gives a complete page) cannot hold without it. `renderFastChangingData` marks every promise in a rendered ViewState as handled, right after each `fastRender` returns. The template still sees the rejection.
2. **The dev hydration script changed.** It rebuilds rejected promises, and hydration does not listen to them, so the browser logged an uncaught error. Same cause as D.
3. **`asyncGroupAnchor` became `collectAsyncGroups`.** Both targets need the group; the anchor is one of its fields.
4. **A separate smoke page**, `/async-optional-blocks/`, instead of a group in `/async-data/`: before the fix this page stopped the server.
5. **No production-server unit test.** The compiler fixtures cover the emitted templates, and the smoke test covers the real server.
6. **Three `asyncSwapScript` tests replaced.** They matched the escaping text; the new ones run the script and compare the DOM.
7. **The swap script uses `inlineScriptJson` (DL#300)** instead of its own `replace`. DL#300 merged first, and its merge order asks the second PR to switch. The output differs only for U+2028 and U+2029, which are now escaped too.

### Found on the way

- **A rejection with no `when-rejected` is now silent on the server** (Q4). Before, an early one ended the process.

### Claims falsified

- "No change in the three `onAsync` consumers" still holds, but TL;DR 5 implied that the compiler and swap script were enough. Case D needed a runtime change.
- "One failed request leaves a truncated page" was incomplete: the connection also stays open, and an early rejection ends the process.
