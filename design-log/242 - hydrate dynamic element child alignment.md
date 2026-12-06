# Design Log #242 — Hydrate: aligning `adoptDynamicElement` children with the DOM

Status: **IMPLEMENTED (2026-12-03).** Bug fix. Follow-up of DL#241 ("Still open"). Builds on DL#106
(Kindergarten hydration) and DL#102 (mixed-content `adoptText` by position).

## Decisions for the Implementer (TL;DR)

1. **Two-pass claim in `adoptDynamicElement`.** First, create every group and call `_setGroup` on
   dynamic children (`hydrateConditional` / `hydrateForEach`), which register the DOM nodes they own.
   Then walk the significant DOM children for `STATIC` and adopted entries, **skipping nodes a dynamic
   group owns**. This replaces the "phantom STATIC" cleanup.
2. **Every significant text node gets an entry.** The compiler's interactive-children branches emit
   `STATIC` for static text and `adoptTextNode(accessor)` for dynamic text. Before, they emitted
   nothing for text.
3. **`adoptTextNode(accessor)`** (new, `runtime/lib/hydrate.ts`) is a child that receives its DOM text
   node from the walk (`_claim(node)`), not from a compile-time index. If SSR rendered an empty string
   (no text node), it inserts an empty text node before the offered node and does not consume it.

## Problem

`adoptDynamicElement(coord, attrs, children)` (`hydrate.ts:294`) pairs `children` with the element's
significant DOM children through `significantIndex`. Dynamic children (`_setGroup`) do not advance it
(✅ `hydrate.ts:318-320`). Text nodes get no entry from the compiler
(✅ `jay-html-compiler-hydrate.ts`, `if (child.nodeType !== NodeType.ELEMENT_NODE) continue;`).

| Case                                                            | Effect                                                                                                       | Evidence                                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| `<p>{label} <i if="flag">!</i></p>`                             | `{label}` never adopted (no updates)                                                                         | ✅ compiled probe: no `adoptText` emitted     |
| `<div><i if=a>1</i>mid<b if=b>2</b></div>`, both true at SSR    | `STATIC` claims `<i>` (phantom, dropped); `mid` is in no group; re-showing `<b>` inserts it **before** `mid` | ✅ runtime probe: `<i>1</i><b>2</b>mid`       |
| Any static/adopted sibling after a true-at-SSR `if` / `forEach` | Claims the previous sibling's node; Kindergarten offsets drift                                               | ✅ by reading the walk (`hydrate.ts:310-331`) |

## Prior Art / Adjacent Mechanisms

| Mechanism                                         | Solves / constrains                                                                                                                                                                                                                 |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_setGroup` protocol (DL#106)                     | Dynamic children already register their own nodes — the walk can use that to skip them. Reused.                                                                                                                                     |
| `adoptText(coord, acc, ref, childIndex)` (DL#102) | **Null hypothesis — fails here:** a compile-time index is wrong when an earlier `if` was false at SSR (no node) or a `forEach` rendered N≠1 items. Kept for the non-interactive mixed-content path, where every sibling is present. |
| Phantom-STATIC cleanup (`hydrate.ts:333-350`)     | Repaired only `STATIC` groups after the fact; the skip in pass 2 makes it unnecessary. Removed.                                                                                                                                     |

## Design

```ts
// hydrate.ts
export function adoptTextNode<ViewState>(
  accessor: (vs: ViewState, ...parents: any[]) => string | number | boolean,
): ClaimingChild<ViewState>; // BaseJayElement + _claim(node: ChildNode | undefined): boolean
```

`adoptDynamicElement`:

1. `groups[i] = kindergarten.newGroup()` for each child; `_setGroup` the dynamic ones; collect
   `owned = ⋃ group.children` of dynamic groups.
2. `next()` = the next significant child not in `owned`. For `STATIC` → claim `next()`; for a claiming
   child → `child._claim(next())` (returns whether the node was consumed); for an adopted element →
   claim `next()`.

Compiler (`renderHydrateElementContent` interactive branch and the forEach item
`itemHasInteractiveChildren` branch): for each significant text node, emit `adoptTextNode(acc)` when
it has an interactive binding (same test as DL#102), else `STATIC`.

## Scope pre-mortem — not handled

- Non-interactive mixed content (`adoptElement` + `adoptText(…, index)`) — unchanged; no dynamic
  siblings, so the index is stable.
- Adjacent text nodes merged by the HTML parser (two bindings separated only by a comment) — out of
  scope.

## Verification

- Runtime: the two-conditional probe re-shows `<b>` after `mid`; dynamic text beside an `if` updates,
  including empty-at-SSR text.
- Compiler: fixture with text beside an interactive `if` (page element + forEach item); goldens with
  `adoptDynamicElement` and text siblings gain `STATIC` / `adoptTextNode` entries.
- compiler-jay-html, runtime, smoke-test suites green; Playwright check on a smoke page.

## Implementation Results

Tests: runtime 311 ✓ (3 skipped), component 61 ✓, secure 106 ✓, compiler-jay-html 800 ✓ (4 skipped),
stack-client-runtime 35 ✓, dev-server 812 ✓, stack-cli 232 ✓, smoke-test 96/96 ✓.

**Live check (Playwright, smoke `/parent-binding-region/`).** Two new paragraphs: page-level
`Stock: {stockLabel} <em if="lowStock">low!</em> today` and, in the region body,
`{$parent.stockLabel} <em if="$parent.lowStock">low!</em>`. Restock 3 → 4 → 5 updates both texts, and the
`<em>` hides at 5 while the trailing `today` stays in place. No console errors.

**Shipped.**

- `hydrate.ts`: `adoptTextNode` + `ClaimingChild`; two-pass `adoptDynamicElement` (dynamic `_setGroup`
  first, then positional claims skipping owned nodes). Phantom-STATIC cleanup removed. Exported from
  `runtime/lib/index.ts`; `Import.adoptTextNode` in compiler-shared.
- Compiler: `renderDynamicElementTextChild` emits `STATIC` / `adoptTextNode(acc)` for every significant
  text child in both interactive branches (`renderHydrateElementContent`, forEach item).
- Fixture `conditions/text-beside-conditional` (element / hydrate / server). Runtime tests in
  `hydrate-conditional.test.ts`: two-conditional re-show order (the original probe), text update in
  place, conditional false at SSR, empty-at-SSR text.

**Deviations.**

1. **Claim rule for empty-at-SSR text.** A text child claims the next unowned text node only if
   reaching it did not pass a node owned by a **later** `if`/`forEach` group. Otherwise SSR rendered
   an empty string, and the created empty text node is inserted through the child's group
   (`ensureNode`), so its position comes from the earlier groups. The design inserted it before the
   offered node, which appended it to the end when the next node was a later dynamic node.
2. **Obsolete "exact 3a" runtime test updated.** It hand-encoded a phantom `STATIC` for an absent
   fast-phase conditional, a shape the compiler no longer emits: since DL#144 that is a guarded spread
   (`...(vs.fastHidden ? [adoptElement(…)] : [])`), as `dev-server/test/3a-page-conditional-phases/
expected-hydrate.ts` shows. The test now matches the current compiler shape; the scenario and
   assertions are unchanged.
3. **No golden churn.** No existing fixture had text beside an interactive child.

## Revision — one `adoptText` for every text case (2026-12-04)

Review (yoav): keep the runtime small; two text functions spread the logic. **`adoptTextNode` is folded
into `adoptText`**, which now has two call forms over one internal binder (claim, create when empty,
initialize from DOM, update with the parent chain):

- `adoptText(accessor)` — positional child of `adoptDynamicElement` (text among siblings).
- `adoptText(coordinate, accessor, ref?)` — the element at `coordinate` holds only this text; it stands
  for that element in its parent. Unchanged at every existing call site.

**`childIndex` is removed.** The DL#102 mixed-content branch (`adoptElement` + `adoptText(coord, acc,
undefined, index)`) is deleted. Mixed content compiles through the same `adoptDynamicElement` branch
(`hasInteractiveChildren || hasMixedContentDynamicText`). The server gives the element siblings of mixed
content coordinates too (`parentHasInteractiveChildren`), and every hydrate coordinate in the affected
fixtures is present in the server output (checked per fixture).

**Whitespace-only dynamic text.** The walk now runs over raw `childNodes`. Element/STATIC entries skip
whitespace-only text (template formatting); a text entry takes the next text node even when it is
whitespace-only. Dynamic text is never a separate node from formatting whitespace (adjacent text merges),
so this is unambiguous. Runtime test: `"{a} "` rendered with `a = ''`.

**Corrections found along the way** (goldens had recorded the gaps):

- `basics/dynamic-attr-with-child-ref`: `<label class="{…}"><input ref> {label}</label>`. The DL#102
  branch excluded dynamic-attribute parents (`&& !hasDynamicAttrs`), so `{label}` was never adopted.
- `basics/mixed-content-dynamic-text` server golden had no server test; its `<button>` now carries a
  coordinate. Server tests added for both basics fixtures.

Tests: runtime 312 ✓, component 61 ✓, secure 106 ✓, compiler-jay-html 802 ✓, stack-client-runtime
35 ✓, dev-server 812 ✓, stack-cli 232 ✓, smoke 96/96 ✓; Playwright checks on `/parent-binding-region/`
(DL#241 + DL#242 paragraphs) clean.

## Revision 2 — `adoptText(accessor, coordinate?)` and mismatch warning (2026-12-05)

Review (yoav):

1. **Consistent argument order.** The accessor is always first; the coordinate is the optional second
   argument: `adoptText(accessor)` (positional child) / `adoptText(accessor, coordinate)` (element
   holding only text). Revision 1 had `adoptText(coordinate, accessor, ref?)` only to leave call sites
   unchanged. The `ref` parameter is removed: the compiler never passed it, because an element with a
   ref is always emitted as `adoptElement(coord, attrs, [adoptText(acc, coord)], ref)`.
2. **No silent adoption failure.** A missing text node is legitimate only when SSR rendered an empty
   string. Hydration runs on the SSR ViewState, so when the accessor yields non-empty text and no text
   node was found, `adoptText` logs `[jay hydration] adoptText: text "…" not found in DOM [at "coord"]`
   (like `adoptBase` for a missing coordinate). The created node still keeps the text live.

Golden churn: argument swap in compiler-jay-html (37 hydrate goldens) and dev-server (36
`expected-hydrate.ts`). The DL#183 alignment test's coordinate regex now reads `adoptText`'s trailing
coordinate. Runtime tests: 3 for the warning (silent on empty SSR; warns for element and positional
forms).

Tests: runtime 315 ✓ (3 skipped), compiler-jay-html 802 ✓, dev-server 812 ✓, secure 106 ✓,
component 61 ✓, stack-client-runtime 35 ✓, stack-cli 232 ✓, smoke 96/96 ✓. Playwright sweep of all 25
smoke index pages: no hydration warnings or page errors (only `/throw-error/`'s intentional 500).
