# Design Log 282 — Hoist hydrate create fallbacks

## Decisions for the Implementer (TL;DR)

- **Problem:** the hydrate target emits each false-at-SSR create fallback (DL#100) once in its own `hydrateConditional`/`hydrateForEach` **and again inside every ancestor's create fallback**. A subtree at nesting depth _d_ is emitted _d_+1 times.
- **Fix:** while compiling a page, hoist each create fallback the hydrate path emits into a named, typed `const`. An ancestor's create-mode `c(...)` / `forEach(...)` for **the same element node** then passes that name instead of re-inlining the body.
- **One create renderer first:** the hydrate path's two hand-written copies of the element renderer are replaced by the element target's own (`renderElementBody`). Both sides of the guard then come from the same code.
- **Registry key = the `HTMLElement` node**, not the text. **Guard = text equality with all whitespace removed.** Collapsing whitespace is not enough (Q1). Otherwise the body stays inline.
- **One registry per emitted function.** Consts are emitted inside the function that references them (`hydrate()` or `_headlessX<n>HydrateRender`), after its refs-manager block. The text guard does **not** protect against a const from another function (Q2).
- **Consts are annotated** `(): BaseJayElement<VS> =>` / `(vs1: ItemVS): BaseJayElement<ItemVS> =>`. Without it the accessors' `vs` is `unknown` (TS2339).
- **`$parent` bodies (DL#193) are hoisted too:** they take the ancestor data as `_pN` parameters and capture nothing. The `dependsOnParent` flag stays at the call site.
- **Order is safe:** a child registers before its ancestor's create render reaches it, and the consts are arrow functions called lazily.
- **No runtime change:** `hydrateConditional`/`hydrateForEach`/`c`/`forEach` already take a callback, and a named const is a callback.
- **Out of scope (deferred):** the 3 MB inline dev source map, `<template>` cloning for static create subtrees, inline CSS in the page, and sharing headless-instance create code.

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
| DL#193 `$parent` widened closures (`parentDepth`) ✅                                                  | No constraint: `(vs2, _p1) => _p1.name` receives the parent as a parameter, so the body is closed.                                                |
| Validation / agent-kit (CLAUDE.md prevention order)                                                   | Neither applies: deep `if` nesting is legitimate jay-html. Advising authors to nest less would be a workaround. This is a compiler-output defect. |

**Null hypothesis:** "minifier/gzip already dedupe" is false. Minifiers don't merge identical closures, and gzip's 32 KB window misses most copies ✅ (numbers above).

## Questions and Answers

1. **Key by text hash instead of by node?** Identical text in different scopes could bind differently. Answer: key by node, and compare text as a guard. **How to normalize?** Remove all whitespace. The two paths differ in whether whitespace exists at all (`[ dt(` vs `[dt(`), so collapsing runs matched only 2 of 28 reuse sites in the repo fixtures, and removing it matched 28 of 28 ✅ (instrumented compiler). It cannot hide a real difference in string content, because both texts come from the same node.
2. **Module scope or inside `hydrate()`?** Inside the function that uses them. Create bodies reference ref consts declared in its refs-manager block ✅ (`const [refManager, [refDel]] = …` inside `hydrate()`). A headless region body compiles to its own module-level function, so it needs its own registry: with one shared registry, a region inside an `if` gave 5 sites where the text matched but the const was in another function ✅, i.e. a `ReferenceError`.
3. **Hoist a body referenced only once?** Yes, for simplicity: every create fallback the hydrate path emits is hoisted. The cost is about 20 bytes per body, and it avoids a two-pass emitter.
4. **Headless instances in create mode** use a shared counter, so names differ between copies ✅. The guard fails and the body stays inline, **and so does every ancestor's**, because each contains the differing name. Accepted for now; a fixture pins it.
5. **Should a guard miss warn?** No user-facing warning; it's compiler-internal. Fixtures pin the expected output.
6. **Why did the two renderers differ?** `renderHydrateElement` hand-writes `e()`/`de()` for the element root, ignoring namespaces. Besides whitespace this is a bug: `<g if="…">` in an `<svg>`, false at SSR, is created with `e('g')` (an HTML element) instead of `svg('g')` ✅. Answer: share the renderer instead of teaching the guard about the differences.
7. **`<recurse>` in a create body?** Already a validation error in the hydrate target ✅, which has no `renderRecursiveRegion_*` functions. The shared renderer must keep it an error.

## Design

### Data

```ts
// jay-html-compiler.ts
interface HoistedCreate {
    name: string; // create_<sanitized coordinate>[_n]
    key: string; // rendered body with all whitespace removed (guard)
    code: string; // const create_X = (…): BaseJayElement<VS> => …;
}
/** One per emitted function. */
type HoistedCreates = Map<HTMLElement, HoistedCreate>;

// HydrateContext, RenderContext
hoistedCreates?: HoistedCreates; // undefined outside the hydrate target
```

### Flow

1. `renderElementBody(element, context)` exposes the element target's rendering of an element without its `if`/`forEach` directive. Both hydrate create paths call it.
2. `renderHydrate` creates a registry for `hydrate()`; `renderHydrateHeadlessInstance` creates a new one for its adopt render function. Contexts for functions compiled by the element target (`renderHeadlessInstance`, the region's create version) carry **no** registry.
3. The hydrate conditional and forEach branches register `{node → HoistedCreate}` and emit `hydrateConditional(cond, adopt, create_X, coord)` / `hydrateForEach(acc, tb, coord, adopt, create_X[, true])`.
4. Element-target `renderNode`, conditional and forEach branches: if `context.hoistedCreates?.get(htmlElement)` matches the guard, emit `c(cond, create_X)` / `forEach(acc, create_X, trackBy[, true])`.
5. Each function emits its consts, in registration order, between its refs manager and `const render = …`.

### Runtime trace (no change) ✅

`hydrateConditional(condition, adoptExisting, createFallback, coordinate)` takes `createFallback: (() => BaseJayElement) | undefined` (`runtime/lib/hydrate.ts` L384–389) and calls it lazily when adoption fails (DL#100). A const arrow is the same value as an inline arrow. The construction context is read when the fallback is **called** (`currentConstructionContext()` inside `e`/`de`), not when it is defined ✅ (`runtime/lib/element.ts` L63, L177; refs in `references-manager.ts` L153). So defining it earlier inside `hydrate()` is equivalent.

## Verification Criteria

- Fixture `hydrate/nested-conditional-hoist`: 3-deep nested interactive `if`s. Each create body text appears **exactly once** in `generated-element-hydrate.ts`, and ancestors reference the child const.
- Fixture with `if` inside `forEach` inside `if`: the item create is hoisted with its param and reused by the ancestor's `forEach(...)`.
- Fixture with `{$parent.x}` in a nested body: hoisted, with `true` kept at both call sites.
- Fixture with a region inside an `if`, with nested `if`s in the region body: every const is declared in the function that references it. The region also makes the outer bodies miss the guard and stay inline.
- Fixture with `if` on an SVG child: the create body uses `svg(...)`.
- The new fixtures type-check.
- All existing `compiler-jay-html`, `runtime` and `dev-server` hydration tests pass. Existing hydrate fixtures are regenerated, and the diffs show only hoisting.
- Smoke-test app: a false-at-SSR conditional still appears when toggled on (Level-3 path), with no console errors.
- AIditor page: minified hydrate code ≤ 300 KB and gzip ≤ 60 KB. The page has grown since the Problem table: at `jay-aiditor@1c73a1f` the baseline is 907 KB minified / 127 KB gzip ✅ (whole generated module, esbuild minify + gzip).

## Scope Pre-mortem

| Not handled                                               | Decision                                                                                       |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 3 MB inline source map in dev `?jay-hydrate` modules      | Defer: own DL (dev-server/vite-plugin, not the compiler).                                      |
| Static create subtrees built by `e()` chains              | Defer: `<template>`-clone idea, touches runtime.                                               |
| Guard misses (headless instances and all their ancestors) | Accept: AIditor has no `<jay:…>` tags. Revisit if a region-heavy page shows large create code. |
| Inline CSS (243 KB) in page HTML                          | Out of scope (not the hydrate script).                                                         |
| Element target (non-hydrate client render)                | Unaffected: registry is `undefined` there.                                                     |

## Implementation Plan

1. **Phase 1 — shared create renderer** (own commit): `renderElementBody`, used by both hydrate create paths. SVG fixture; `<recurse>` stays an error.
2. **Phase 2 — tests first:** add the remaining fixtures above with expected output.
3. **Phase 3 — compiler:** per-function registry, registration, reuse in `c`/`renderForEach`, emission in `renderHydrate` and `renderHydrateHeadlessInstance`.
4. **Phase 4 — regenerate** existing hydrate fixtures (`compiler-jay-html`, and `dev-server`'s `expected-hydrate.ts`), run the `compiler-jay-html` + `runtime` + `stack-client-runtime` + `dev-server` suites, smoke-test app, and AIditor size measurement. Append Implementation Results.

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
const create_0_1_2 = (): BaseJayElement<PageViewState> => e('span', {}, [dt((vs) => vs.title)]);
const create_0_1 = (): BaseJayElement<PageViewState> => de('div', {}, [c((vs) => vs.tab, create_0_1_2)]);
// …
hydrateConditional((vs) => vs.open, () => adoptElement('0/1', {}, [ /* … */ ]), create_0_1, '0/1'),
hydrateConditional((vs) => vs.tab, () => adoptText('0/1/2', (vs) => vs.title), create_0_1_2, '0/1/2'),
```

## Trade-offs

- **Pro:** about 3× smaller minified hydrate code on deep pages, plus less parse time and a smaller source map. No runtime or API change.
- **Con:** generated code is less linear to read (bodies sit away from their call sites). The const names carry the coordinate to help.
- **Con:** the ancestor still renders its subtree at compile time to run the guard, so compile time is unchanged (no work saved, only bytes).
- **Rejected:** post-processing the emitted text with a regex dedupe. It's fragile across indentation and scope. Revisit if: the guard-miss rate on real pages stays high.

## Implementation Results

All four phases are implemented.

**Code:** `renderElementBody` in `jay-html-compiler.ts` (phase 1); `hoisted-creates.ts` holds the registry, guard and const emission; the hydrate conditional/forEach branches register, and element-target `c`/`renderForEach` reuse.

**AIditor** (`jay-aiditor@1c73a1f`, whole generated module, esbuild minify + gzip):

|                 | Before  | After  | Change | Target      |
| --------------- | ------- | ------ | ------ | ----------- |
| Generated TS    | 1.48 MB | 598 KB | −60%   |             |
| Minified        | 907 KB  | 292 KB | −68%   | ≤ 300 KB ✅ |
| Minified + gzip | 127 KB  | 62 KB  | −51%   | ≤ 60 KB ❌  |

Gzip misses its absolute target by 2 KB. The target was set on an earlier, smaller version of the page; the relative saving matches the prototype (−52%).

**Tests:** `compiler-jay-html` 953 passing, `runtime` 349, `stack-client-runtime` 35, `rollup-plugin` 47, `production-build` 125, `dev-server` hydration 987 across two shards plus 133 others, smoke test 161. Type checks pass for `compiler-jay-html` and `dev-server`. New browser fixture `10f-hoisted-create` toggles nested content that is absent at SSR (refs, `$parent`, forEach, SVG namespace).

`dev-server` hydration tests occasionally time out ("Hydration did not complete within 5s") on a varying fixture. The unmodified compiler does the same, so it is not caused by this change.

**Deviations**

- The registry is a class (`HoistedCreates`: `register` / `find` / `render`), not a bare `Map`, so naming and the guard live in one place.
- `generateElementHydrateFile` dropped a structural region's `<Contract>ViewState` import as always unused. A hoisted const is typed by it, so it is now dropped only when unreferenced.
- A forEach item whose own attributes bind `$parent` now also sets `dependsOnParent`: the shared renderer reports the root element's climb, which the hand-written copy ignored.

**Claims falsified:** none after the review corrections. (The pre-review draft's whitespace-collapsing guard, single registry in `hydrate()`, and "`$parent` bodies capture enclosing item vars" were wrong and were corrected in the design before implementation.)
