# 301 - async blocks in tables and paragraphs

**Status: [Implemented]** — 2026-12-29. Follow-up of DL#299 (PR 295), found while reviewing it.

## Decisions for the Implementer (TL;DR)

1. **No wrapper for `when-loading`.** The server writes `jay-async="p:pending"` on the `when-loading` element itself, instead of wrapping it in `<div jay-async="p:pending">`. The group still takes exactly one node, so hydrate keeps its one `STATIC` (DL#244 decision 4).
2. **The swap script parses inside a `<template>`, not a `<div>`.** `d=document.createElement('template'); d.innerHTML=…; t.replaceWith(d.content.firstChild)`. A `<template>` accepts `<tr>`, `<td>`, `<li>` and `<option>` as content; a `<div>` drops the table tags.
3. **The client target does not change.** It already creates the `when-*` elements with no wrapper (`generated-element.ts` of `async/async-simple-types`: `pending(… () => e('span', …))`), so the server now matches it.
4. **Sites need a rebuild**, like DL#299: the placeholder is in the compiled server element.

## Background

The server renders an async group at its anchor (DL#299) as one pending node and registers `onAsync`. When the promise settles, `asyncSwapScript` finds `[jay-async="p:pending"]` and replaces it with the resolved or rejected HTML. Hydrate treats the group as one `STATIC` child.

## Problem

Two parts of this path produce HTML that the browser parser rearranges. Measured in jsdom (parse5, the HTML spec's parser) at `a4065d060` with `asyncSwapScript` from `ssr-runtime`:

| Where the group stands                                               | Result                                                                                                                         |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `<tbody>`, resolved content is a `<tr>`                              | ✅ The parser drops `<tr>` and `<td>` parsed in a `<div>`: the body gets the bare text `row`                                   |
| `<tbody>`, `when-loading` is a `<tr>`                                | ✅ The parser moves the `<div jay-async>` before the table (foster parenting). The loading row stays, the content goes outside |
| `<p>`, any `when-loading`                                            | ✅ `<div>` closes the `<p>`: the paragraph is split at server render, before any swap                                          |
| `<select>`, `when-loading` is an `<option>`                          | ✅ The parser drops the `<div>` tag in a `<select>`: the placeholder is gone and the loading option stays                      |
| `<ul>` with `<li>`, `<select>` with `<option>` and no `when-loading` | ✅ Works today                                                                                                                 |

Two causes:

- **A. The wrapper.** `jay-html-compiler-server.ts:1037` writes `'<div jay-async="${propName}:pending">'` around the rendered `when-loading` element (`:1040`). The parser keeps a misplaced `<div>` almost everywhere (✅ probed: kept in `<ul>`, `<button>`, `<h1>`, `<span>`). It rearranges it only in three contexts: table parts move it out (foster parenting), `<p>` closes before it, `<select>` drops its tag. ✅ read; the fixture `async/async-simple-types/generated-server-element.ts:16-19` shows `<div jay-async="p1:pending"><span …>Still loading`.
- **B. The swap parse context.** `async-swap-script.ts:12` parses the new HTML with `div.innerHTML`. A `<div>` context drops only table-internal tags: `<tr>`, `<td>`, `<tbody>`, `<caption>` lose their tags and keep their text; `<li>` and `<option>` survive. ✅ probed.

Tables are the only context both causes reach; `<p>` and `<select>` are reached by A only.

### In Chromium: smoke page `/async-in-context/`

✅ Ran `test/smoke.test.ts -t async-in-context` in dev and production (Playwright Chromium): 16 failed, 8 passed, the same in both modes.

| Case (class)           | What Chromium shows                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.table-rows`          | The text `row` above the table; the loading row stays                                                                                                |
| `.table-resolved-only` | The bare text `cells` in `<tbody>`, no row (B only)                                                                                                  |
| `.table-cell`          | The text `cell` above the table; the loading cell stays                                                                                              |
| `.paragraph`           | The `<p>` is split; the note, text and button sit outside it. Hydration warns twice and the count does not update                                    |
| `.select`              | Works. Chromium keeps a `<div>` in a `<select>` (its customizable-select parser); jsdom drops it. ⚠️ Not run in Firefox or Safari                    |
| `.svg`                 | The `<div>` leaves the `<svg>` (an HTML tag in SVG content ends it), and the swapped-in `<text>` is an HTML element, not SVG: the label is not drawn |
| `.list` (control)      | Works                                                                                                                                                |

The hydration warnings for `.paragraph`: `coordinate comment "S0/0/4/t0" not found in DOM` and `adoptDynamicElement "S0/0/4": 0 unclaimed DOM nodes for 1 STATIC entries`.

**SVG is a third case for cause B.** A `<template>` parses its content as HTML, so TL;DR 2 alone does not create an SVG `<text>`. See Q5.

The wrapper also makes the server differ from the client target, which has no wrapper: a selector like `.list > span` matches on a client render and not on a server render.

## Prior Art / Adjacent Mechanisms

| Mechanism                                       | Relation                                                                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| DL#119, async SSR and swap scripts              | Introduced the wrapper and the `div` parse. Neither choice is argued there for tables.                                                       |
| DL#244 decision 4, one `STATIC` per group       | ♻️ Holds: the group stays one node before and after the swap. This design keeps that invariant.                                              |
| DL#299, `<template jay-async>` placeholder      | ✅ Already table-safe (`jay-html-compiler-server.ts:1047`, probe row 1 parses it inside `<tbody>`). It covers groups with no `when-loading`. |
| DL#299 `EMPTY_ASYNC_CONTENT` (`:1000`)          | Chose `<template>` because it "is valid inside `<ul>`, `<table>` and `<p>`". Same reasoning, applied to the other two nodes.                 |
| `collectAsyncGroups` (`jay-html-helpers.ts:95`) | Decides the anchor for server and hydrate. Unchanged.                                                                                        |
| DL#300 `inlineScriptJson`                       | The swap script keeps using it.                                                                                                              |

**Null hypothesis.** No new mechanism: both changes edit an existing string. The swap script change uses a browser primitive (`<template>` parsing) instead of a new runtime facility.

## Questions and Answers

**Q1. Validation, documentation or framework code?**

Proposal: framework code. A validation could only forbid `when-*` inside tables and paragraphs, but the client target supports it and the contract has no say in where the designer puts it. The fix is two string changes.

**Q2. Keep `jay-async` on the element after the swap?**

Proposal: nothing to keep. The swap replaces the whole pending element, attribute included, as it replaces the `<div>` today.

**Q3. `firstChild` or `firstElementChild` after parsing?**

Proposal: `firstChild`, as today. Resolved and rejected templates start with `'<tag'` (`renderServerElementAsString`, `jay-html-compiler-server.ts:643`), and an absent block gives `<template></template>`. ⚠️ assumed for every template form; the fixtures in phase 1 check it.

**Q4. Fix the hydration of resolved content (`hydrateAsync`) here?**

Proposal: no. DL#244 records that `hydrateAsync` is implemented nowhere, and resolved content stays static. That is a separate gap, unchanged by this design.

**Q5. How does the swap script create SVG content?**

Proposal: parse in the placeholder's namespace. When `t.namespaceURI` is SVG, wrap the HTML in `<svg>…</svg>` before parsing it in the `<template>`, and take the first child of that `<svg>`. ⚠️ Not yet probed. The alternative, the server sending the namespace with the swap call, needs the compiler to know it at the group's position, which it does (`tag-to-namespace.ts`), but adds an argument to `asyncSwapScript`.

## Design

### Server compiler

`renderServerAsyncGroup` (`jay-html-compiler-server.ts:1009`) stops writing the wrapper. `renderServerElementContent` (`:845`) takes one more option, an attribute to add to the opening tag:

```ts
function renderServerElementContent(
  element: HTMLElement,
  context: ServerContext,
  options?: { isRoot?: boolean; asyncPending?: string },
): RenderFragment;
```

```ts
// ❌ today
w('<div jay-async="p1:pending">');
w('<span');
w(' jay-coordinate="S0/0/2">');
w('Still loading');

// ✅ after
w('<span');
w(' jay-async="p1:pending"');
w(' jay-coordinate="S0/0/2">');
w('Still loading');
```

### Swap script

```ts
// ❌ today: a <div> drops <tr> and <td>
var d=document.createElement('div');d.innerHTML=…;t.replaceWith(d.firstChild);

// ✅ after
var d=document.createElement('template');d.innerHTML=…;t.replaceWith(d.content.firstChild);
```

### Hydrate

No change. `renderAsyncGroupPosition` (`jay-html-compiler-hydrate.ts:1080`) emits one `STATIC` at the anchor; the anchor is still one node.

### One group, traced

`<tbody><tr when-loading="rows"><td>Loading</td></tr><tr when-resolved="rows"><td>{name}</td></tr></tbody>`:

1. The server writes `<tr jay-async="rows:pending" …><td>Loading</td></tr>` inside `<tbody>`. The parser keeps it in place: a `<tr>` belongs in a `<tbody>`.
2. Hydrate adopts the `<tbody>` and skips one child with `STATIC`.
3. The promise resolves. `fetch-page-handler.ts:356` (production) or `generate-ssr-response.ts:165` (dev) writes `asyncSwapScript('rows', '<tr …><td>Ann</td></tr>')`.
4. The script parses the row inside a `<template>`, gets the `<tr>`, and replaces the pending row 1:1.

## Verification Criteria

1. Every row of the Problem table shows the resolved content in place, in jsdom and in Chrome, in dev and production.
2. A `<tr when-loading>` stays inside its table until the swap.
3. A `<p>` holding an async group is one paragraph after server render, and an `<option when-loading>` in a `<select>` is replaced.
4. Existing async fixtures change only by losing the wrapper; their hydration tests still pass.

## Scope Pre-mortem

| Gap                                                                  | Decision                                            |
| -------------------------------------------------------------------- | --------------------------------------------------- |
| `when-*` directly inside a `forEach` item (DL#244 deferred)          | Unchanged; still its own DL.                        |
| Resolved content is not hydrated (`hydrateAsync`)                    | Unchanged; Q4.                                      |
| User CSS that relied on the `<div>` wrapper                          | Accepted: the client never had it. Changelog entry. |
| A rejection with no `when-rejected` is silent on the server (DL#299) | Unchanged.                                          |

## Implementation Plan

1. **Tests that fail first.**
   - `ssr-runtime/test/async-swap-script.test.ts`: swapping a `<tr>` into `<tbody>`, a `<td>` into `<tr>` and an `<li>` into `<ul>` keeps the tags.
   - `compiler-jay-html` fixture `async/async-in-table`: server and hydrate output for a `<tbody>` group, a `<p>` group and a `<select>` group.
   - Regenerate the existing async server fixtures (`UPDATE_FIXTURES=1`) and the `11*` `expected-ssr.html` files; review that only the wrapper goes away.
   - `dev-server/test/11i-async-in-table`: one fixture in the three modes of `testFixture`.
2. **Server compiler and swap script.**
3. **Smoke page** `/async-in-table/`, linked from the index page and visited in `test/smoke.test.ts`, run on dev and production.
4. **Changelogs** (`compiler-jay-html`, `stack-cli`) and index. Run the package suites, then `yarn confirm:changed`.

## Trade-offs

- **Attribute on the element, not a different wrapper tag.** A table-specific wrapper (`<tbody>`, `<tr>`) would depend on the parent and still fail inside `<p>`. The element is already the one node the group needs.
- **`<template>` parsing, not per-parent wrapping in the swap script.** It handles every context with one line and no knowledge of the parent.

## Implementation Results

Approved 2026-12-29 as proposed, Q1–Q5 included. Rebased on `main` after PR 295 merged (fast-forward to `8a4a282aa`).

### What changed

- `ssr-runtime/lib/async-swap-script.ts`: parses in a `<template>`; when the placeholder is an SVG element (`t.namespaceURI`), wraps the HTML in `<svg>` and takes that element's first child (Q5).
- `jay-html-compiler-server.ts`: `renderServerElementContent` takes `asyncPending`, written as `jay-async="p:pending"` before `jay-coordinate`; `renderServerAsyncGroup` no longer writes the `<div>`.
- Tests: 8 new swap-script cases (row, row with no loading, cell, item, option, span in `<p>`, absent block, SVG `<text>`); compiler fixture `async/async-in-table` (server and hydrate; tbody, resolved-only tbody, `<p>`, `<select>`, `<svg>`); dev-server fixture `11i-async-in-table` (SSR, hydrate, click in the `<p>`).
- Regenerated fixtures: 5 compiler server fixtures and 7 `11*/expected-ssr.html` lose only the wrapper; the `expected-hydrate.ts` files do not change (✅ `git diff -w` empty).
- Changelogs: `compiler-jay-html`, `stack-cli`.

### Test results

| Suite                                           | Result                                                  |
| ----------------------------------------------- | ------------------------------------------------------- |
| `ssr-runtime` (all)                             | 56/56 (the 4 table and SVG cases failed before the fix) |
| `compiler-jay-html` (all)                       | 1138 passed, 2 expected fail                            |
| `dev-server` `hydration-async.test.ts`          | 107/107                                                 |
| smoke `-t async-in-context`, dev and production | 24/24 (8/24 before the fix)                             |

### Deviations

- The smoke page is `/async-in-context/`, not `/async-in-table/` (plan step 3): it was written before the fix, with the `<p>`, `<select>`, `<svg>` and `<ul>` cases, and it covers step 3.
- `11i-async-in-table` has no `<select>` case: its row in the Problem table passes in Chromium before the fix, so it would not show the change; the swap-script and compiler fixtures cover it.

### Claims falsified

- Q5's ⚠️ (wrapping in `<svg>` gives an SVG element) is now ✅ by the swap-script test. None falsified.
- Q3's ⚠️ (`firstChild` is right for every template form) is ✅ for the forms in the fixtures: element, empty `<template>`.
