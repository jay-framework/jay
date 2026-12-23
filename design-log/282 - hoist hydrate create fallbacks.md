# Design Log 282 — Hoist hydrate create fallbacks

## Decisions for the Implementer (TL;DR)

- **Problem:** the hydrate target emits each false-at-SSR create fallback (DL#100) once in its own `hydrateConditional`/`hydrateForEach` **and again inside every ancestor's create fallback**. A subtree at nesting depth _d_ is emitted _d_+1 times.
- **Fix:** while compiling a page, hoist each create fallback the hydrate path emits into a named `const` inside `hydrate()`. An ancestor's create-mode `c(...)` / `forEach(...)` for **the same element node** then passes that name instead of re-inlining the body.
- **Registry key = the `HTMLElement` node**, not the text. **Guard = whitespace-normalized text equality**: the ancestor renders its subtree as today, and the name is used only when the result matches the registered body exactly. Otherwise it stays inline. A mismatch costs bytes, never correctness.
- **Hoist only closed bodies:** `parentDepth === 0` (no `$parent` widened closure, DL#193). Hoisted consts live **inside** `hydrate()`, after the refs-manager block, because create bodies reference ref consts declared there.
- **Order is safe:** the hydrate path registers a child before the ancestor's create render reaches it, and the consts are arrow functions called lazily, so declaration order inside `hydrate()` does not matter for TDZ.
- **No runtime change:** `hydrateConditional`/`hydrateForEach`/`c`/`forEach` already take a callback, and a named const is a callback.
- **Out of scope (deferred):** the 3 MB inline dev source map, `<template>` cloning for static create subtrees, and inline CSS in the page.

## Background

DL#100 added the Level-3 create fallback. For every interactive `if=` the hydrate compiler emits:

```ts
hydrateConditional(cond, () => adoptElement(...), () => de('div', {...}, [...children...]), '<coord>')
```

The create callback renders the element's children through the **element target** `renderNode` ✅ (`jay-html-compiler-hydrate.ts` L220–265). The `hydrateForEach` `createItem` callback does the same ✅ (L520–575). Inside that element-target render, nested conditionals and collections become `c(cond, () => …)` and `forEach(acc, (vs1) => { return … }, trackBy)` ✅ (`jay-html-compiler.ts` L808–846).

## Problem

Measured on the AIditor editor page (`page.jay-html`, 466 KB, of which 243 KB is inline CSS) ✅ (measured on the generated `aiditor.hydrate.js`):

| Part                      | Size                                        |
| ------------------------- | ------------------------------------------- |
| Generated hydrate module  | 4.7 MB, 20k lines                           |
| ↳ inline source map (dev) | 3.0 MB                                      |
| ↳ code                    | 1.74 MB → **817 KB minified / 110 KB gzip** |
| ↳ adopt (hydration) code  | ~100 KB min                                 |
| ↳ create-mode code        | **717 KB min (88%)**, ~159 KB of it unique  |

The page has 492 `hydrateConditional` and 100 `hydrateForEach` calls, nested up to 8 deep ✅. 241 of the 243 non-trivial create fallbacks appear verbatim inside an ancestor's create fallback ✅. Gzip recovers little of this because the copies are usually more than 32 KB apart, beyond its window ✅ (110 KB gzip vs 53 KB after dedup, see below).

```mermaid
flowchart TD
  A["if=isMainVisible (depth 0)"] -->|create body inlines| B["whole editor subtree"]
  B --> C["if=panelOpen (depth 1)"]
  C -->|create body inlines| D["panel subtree (copy 2)"]
  D --> E["if=tab==x (depth 2)"]
  E -->|create body inlines| F["tab subtree (copy 3)"]
```

**Prototype** ✅: rewriting the minified output so every create function is a named const referenced from both `hydrateConditional` and the ancestor `c()` gave **251 KB min (−69%) / 53 KB gzip (−52%)**. The rewritten script parses, and scope analysis found no new unresolved references. This was a text rewrite of minified code, so the compiler fix should land near these numbers, not exactly on them.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                                             | Solves / constrains                                                                                                                               |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| DL#100 create fallback                                                                                | Source of the duplicated bodies. Its semantics stay unchanged.                                                                                    |
| Element-target recursive regions (`renderRecursiveRegion_<ref>`, `jay-html-compiler.ts` ~L785–805) ✅ | Precedent for hoisting a subtree into a named function. Keyed by `<recurse>` ref, not general, so it does not solve this.                         |
| `headlessInstanceDefs` (`renderHydrate` L1562–1580) ✅                                                | Precedent for collecting extra definitions during the walk and emitting them alongside `hydrate()`.                                               |
| `preAdoptRefNameGenerator` (L521–537) ✅                                                              | Constraint: the adopt and create paths must arrive at the same ref names. The text guard relies on that and also catches cases where it fails.    |
| DL#126 scoped coordinates                                                                             | Coordinates repeat across collection items, so they cannot be the registry key. Use the node. They can still seed readable const names.           |
| DL#193 `$parent` widened closures (`parentDepth`)                                                     | Constraint: such bodies capture enclosing item vars and are not hoisted.                                                                          |
| Validation / agent-kit (CLAUDE.md prevention order)                                                   | Neither applies: deep `if` nesting is legitimate jay-html. Advising authors to nest less would be a workaround. This is a compiler-output defect. |

**Null hypothesis:** "minifier/gzip already dedupe" is false. Minifiers don't merge identical closures, and gzip's 32 KB window misses most copies ✅ (numbers above).

## Questions and Answers

1. **Key by text hash instead of by node?** Text alone differs by indentation between the two paths (the hydrate create context starts at `new Indent('    ')`, the ancestor's at a deeper indent ✅ L223–226), and identical text in different scopes could bind differently. Answer: key by node, and compare normalized text as a guard.
2. **Module scope or inside `hydrate()`?** Inside. Create bodies reference ref consts from `renderedRefsManager` ⚠️ (observed in the AIditor output; verify in Phase 1).
3. **Hoist a body referenced only once?** Yes, for simplicity: every create fallback the hydrate path emits is hoisted. The cost is about 20 bytes per body, and it avoids a two-pass emitter.
4. **Headless instances in create mode** use a shared counter, so names differ between copies (L527–529) ✅. Expected outcome: the guard fails and the body stays inline. Count those cases in a test so the residual is visible.
5. **Should a guard miss warn?** No user-facing warning; it's compiler-internal. A fixture asserts the expected hit count.

## Design

### Data

```ts
// jay-html-compiler-hydrate.ts (shared with the element target via RenderContext)
interface HoistedCreate {
    name: string;            // create_<sanitized coordinate>[_n]
    params: string;          // '' for conditionals, '(vs1: ItemVS)' for forEach items
    body: string;            // rendered create expression
    normalized: string;      // body with whitespace collapsed (guard key)
    imports: Imports;
}
type HoistedCreateRegistry = Map<HTMLElement, HoistedCreate>;

// RenderContext (jay-html-compiler.ts)
hoistedCreates?: HoistedCreateRegistry; // set only by the hydrate target
```

### Flow

1. `renderHydrate` creates the registry and puts it on `HydrateContext` and every `RenderContext` it builds (`buildRenderContext`, `createRenderContext`).
2. `renderHydrateElement` (conditional) and the forEach branch build `createBody` as today. If `parentDepth === 0`, they register `{node → HoistedCreate}` and emit `hydrateConditional(cond, adopt, create_X, coord)` / `hydrateForEach(acc, tb, coord, adopt, create_X)`.
3. Element-target `renderNode`, conditional branch: after rendering `childElement`, if `context.hoistedCreates?.get(htmlElement)` exists and its `normalized` equals the normalized `childElement.rendered`, emit `c(cond, create_X)`. The forEach branch does the same and emits `forEach(acc, create_X, trackBy)`.
4. `renderHydrate` emits the registered consts, in registration order, between `renderedRefsManager` and `const render = …`.

### Runtime trace (no change) ✅

`hydrateConditional(condition, adoptExisting, createFallback, coordinate)` takes `createFallback: (() => BaseJayElement) | undefined` (`runtime/lib/hydrate.ts` L384–389) and calls it lazily when adoption fails (DL#100). A const arrow is the same value as an inline arrow. The construction context is read when the fallback is **called** (`currentConstructionContext()` inside `e`/`de`), not when it is defined ⚠️ (verify in Phase 1 that `e()`/`de()` read context at call time). So defining it earlier inside `hydrate()` is equivalent.

## Verification Criteria

- Fixture `hydrate/nested-conditional-hoist`: 3-deep nested interactive `if`s. Each create body text appears **exactly once** in `generated-element-hydrate.ts`, and ancestors reference the child const.
- Fixture with `if` inside `forEach` inside `if`: the item create is hoisted with its param and reused by the ancestor's `forEach(...)`.
- Fixture with `{$parent.x}` in a nested body: that body is **not** hoisted (stays inline).
- Fixture with a headless instance inside a nested `if`: output is still correct (guard miss → inline).
- All existing `compiler-jay-html` and `runtime` hydration tests pass. Existing hydrate fixtures are regenerated, and the diffs show only hoisting.
- Smoke-test app: a false-at-SSR conditional still appears when toggled on (Level-3 path), with no console errors.
- AIditor page: minified hydrate code ≤ 300 KB (target ≈ 251 KB) and gzip ≤ 60 KB, measured with the same esbuild minify + gzip as the Problem table.

## Scope Pre-mortem

| Not handled                                          | Decision                                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 3 MB inline source map in dev `?jay-hydrate` modules | Defer: own DL (dev-server/vite-plugin, not the compiler).                                        |
| Static create subtrees built by `e()` chains         | Defer: `<template>`-clone idea, touches runtime.                                                 |
| Guard misses (headless instances, ref-name drift)    | Accept for now. Q4's test measures them. Revisit if they exceed ~10% of create bytes on AIditor. |
| `$parent` bodies                                     | Not hoisted (correctness first).                                                                 |
| Inline CSS (243 KB) in page HTML                     | Out of scope (not the hydrate script).                                                           |
| Element target (non-hydrate client render)           | Unaffected: registry is `undefined` there.                                                       |

## Implementation Plan

1. **Phase 1 — verify ⚠️ claims:** refs consts in `renderedRefsManager`, and `e()`/`de()` reading construction context at call time.
2. **Phase 2 — tests first:** add the four fixtures above with expected output.
3. **Phase 3 — compiler:** registry type, `RenderContext.hoistedCreates`, registration in the conditional and forEach create paths, reuse in element-target `c`/`renderForEach` call sites, and emission in `renderHydrate`.
4. **Phase 4 — regenerate** existing hydrate fixtures, run the `compiler-jay-html` + `runtime` + `stack-client-runtime` suites, smoke-test app, and AIditor size measurement. Append Implementation Results.

## Examples

❌ Today (nested `if`, child body emitted twice):

```ts
hydrateConditional((vs) => vs.open, () => adoptElement('0/1', {}, [ /* … */ ]),
    () => de('div', {}, [c((vs) => vs.tab, () => e('span', {}, [dt((vs) => vs.title)]))]), '0/1'),
// … deeper in the adopt tree:
hydrateConditional((vs) => vs.tab, () => adoptText('0/1/2', (vs) => vs.title),
    () => e('span', {}, [dt((vs) => vs.title)]), '0/1/2'),
```

✅ After:

```ts
const create_0_1_2 = () => e('span', {}, [dt((vs) => vs.title)]);
const create_0_1 = () => de('div', {}, [c((vs) => vs.tab, create_0_1_2)]);
// …
hydrateConditional((vs) => vs.open, () => adoptElement('0/1', {}, [ /* … */ ]), create_0_1, '0/1'),
hydrateConditional((vs) => vs.tab, () => adoptText('0/1/2', (vs) => vs.title), create_0_1_2, '0/1/2'),
```

## Trade-offs

- **Pro:** about 3× smaller minified hydrate code on deep pages, plus less parse time and a smaller source map. No runtime or API change.
- **Con:** generated code is less linear to read (bodies sit away from their call sites). The const names carry the coordinate to help.
- **Con:** the ancestor still renders its subtree at compile time to run the guard, so compile time is unchanged (no work saved, only bytes).
- **Rejected:** post-processing the emitted text with a regex dedupe. It's fragile across indentation and scope. Revisit if: the guard-miss rate on real pages stays high.
