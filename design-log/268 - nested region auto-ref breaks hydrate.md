# 268 - Nested region auto-ref breaks hydrate

**Status: [Implemented]**

## Decisions for the Implementer (TL;DR)

- **Symptom:** a ref-less `<jay:A>` region whose body contains a ref-less `<jay:B>` region compiles to page
  code that calls `refAr0FreeRefManager` without declaring it. `hydrate()` throws
  `ReferenceError: refAr0FreeRefManager is not defined`, so **the whole page** stays non-interactive, not
  just the region. `jay-stack validate` passes. Found in AIditor ("add a Coverflow gallery" on
  `jay-onsko-shop`: `<jay:category-products>` › `<jay:gallery>` › `forEach="$parent.products"`).
- **Two independent defects, fix both:**
  - **A. Nested region ref is mistaken for a free ref.** The free-ref collectors use the _shared_
    `isComponentType` (`kind === component` only), but region refs are typed `JayTypeAlias`. The ref
    manager uses a _local_ `isComponentType` that does count `JayTypeAlias`. **Fix:** one predicate. Export
    `isComponentRef` from `jay-html-compile-refs.ts` and use it in both collectors.
  - **B. Auto-refs collide across contracts.** `assign-coordinates` numbers ref-less regions **per
    contract** (`AR0` for login-indicator, `AR0` for cart-indicator, `AR0` for category-products). All
    three become page ref `ar0` / const `refAr0`. `mergeRefsTrees` dedups by const name, the first
    wins, and its `freeRefs` are lost. **Fix:** the page-side ref name of an `AR<n>` placeholder is
    contract-qualified (`categoryProductsAr0`). The coordinate key `category-products:AR0` stays unchanged.
- **Not changing:** `AR<n>` placeholders and coordinate keys (dev server, slow-render and assign-coordinates
  all agree on them), DL#198 v1 scope (nested-region free refs stay deferred), runtime.
- **Tests:** two new fixtures under `test/fixtures/contracts/` (element + hydrate generated output) plus a
  hydrate runtime test. Live check: the onsko home page hydrates without a page error.

## Background

DL#196 made every `<jay:X>` a region (a headless instance with an inline body). DL#241 lets a region body
bind the enclosing scope with `$parent.` (data, one hop). DL#198 exposes a region-body element ref that
the contract does not declare ("free ref") on the page as `refs.<region>.<freeRef>`, via a page-side
`<const>FreeRefManager`. DL#206 auto-assigns `ref="AR<n>"` to ref-less regions so coordinates are stable.

The agent-kit (`designer/jay-html-components.md` "Binding page data inside a region") documents exactly the
failing shape: a gallery region with `forEach="$parent.images"`. The only new ingredient here is that the
outer scope is itself a region.

## Problem

Generated hydrate code for the onsko home page (✅ verified: fetched
`/page.jay-html?import&jay-hydrate.ts` from the running dev server; headless Chromium reports the
`PAGEERROR`):

```js
// category-products region: gallery's auto-ref registered as a FREE ref
const _HeadlessCategoryProducts3 = makeHeadlessInstanceComponent(render, categoryProducts,
    "S0/0/3/category-products:AR0", ["ar0"]);

export function hydrate(rootElement, options) {
  const [refManager, [refAr0, refAr1, refSiteFooter]] =
      ReferencesManager.for(options, [], [], ["ar0", "ar1", "siteFooter"], []);
  ...
  childCompHydrate(_HeadlessLoginIndicator0, ..., refAr0()),          // login-indicator:AR0
  childCompHydrate(_HeadlessCartIndicator1,  ..., refAr0()),          // cart-indicator:AR0   ← same ref
  childCompHydrate(_HeadlessCategoryProducts3, ..., refAr0(), refAr0FreeRefManager), // ← undeclared
```

```mermaid
flowchart LR
  G["jay:gallery ref AR0<br/>type JayTypeAlias"] -->|"A: shared isComponentType = false"| F["category-products freeRefs = [ar0]"]
  F --> U["usage emits refAr0FreeRefManager"]
  L["login / cart / category-products<br/>all AR0 → refAr0"] -->|"B: mergeRefsTrees keeps first"| D["merged ref has no freeRefs"]
  D --> X["declaration not emitted"]
  U --> E["ReferenceError in hydrate()"]
  X --> E
```

### Defect A: predicate divergence

- ✅ `compiler-shared/lib/jay-type.ts:210`: `isComponentType = kind === JayTypeKind.component`.
- ✅ `jay-html-compile-refs.ts:27-31`: local `isComponentType` = `JayComponentType || JayTypeAlias || union
of those`, and `isComponentRef` is built on it. `renderRefManagerNode` (`:695-702`) uses it, which is why the
  gallery ref lands in the comp-refs slot (`["ar0"]` 3rd arg) of category-products' manager.
- ✅ Region instance refs are typed `new JayTypeAlias(augmented.type)`: hydrate `jay-html-compiler-hydrate.ts:1004`,
  element `jay-html-compiler.ts:1171`.
- ✅ The free-ref collectors skip with the **shared** predicate: hydrate `:787`, element `:1025`. DL#198
  D-2 says the collector "skips component + contract refs", so the intent was to skip; the predicate is just wrong.

### Defect B: per-contract auto-ref numbering leaks into page ref names

- ✅ `assign-coordinates.ts:152-159` (and `:306-313` in `forEach`): ref-less region →
  `ref = AR${counter[contractName]++}`, written onto the element as `ref="AR0"`.
- ✅ Hydrate `:817-819` / element `:1007-1009`: `refOriginalName = element.attributes.ref || …`, so `AR0`
  is taken as the page ref name: `camelCase('AR0') = 'ar0'`.
- ✅ `RefNameGenerator.newConstantName` (`jay-html-compile-refs.ts:256`) reuses a const when
  `identity` (default = ref name) and scope match, so all three get `refAr0`.
- ✅ `mergeRefsTrees` (`compiler-shared/lib/render-fragment.ts:18-36`) dedups by `constName`, first wins. The
  surviving `ar0` is login-indicator's, which has no `freeRefs`, so `emitFreeRefManager`
  (`jay-html-compile-refs.ts:759-799`) emits nothing.
- B breaks pages on its own once A is fixed. Example: two ref-less regions of different contracts, the
  second has a genuine free ref → its manager is dropped → same `ReferenceError`. It also makes
  `refs.ar0` silently point at one of three unrelated components.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                 | Solves / constrains                                                                                                                                                                                                                                                    |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DL#226 (const name collides across sibling sub-contracts) | Same class of bug: a name derived from too little identity. DL#226 added `identity` to `newConstantName`. Passing an identity here alone gives distinct consts but leaves the **runtime** ref name `ar0` shared, so `.get('ar0')` still aliases. Not sufficient for B. |
| DL#198 free refs                                          | Defines the free-ref path. v1 scope is single-region depth; nested-region free refs are deferred (Q6). Unchanged: after fix A, a nested region simply isn't a free ref.                                                                                                |
| DL#206 `AR<n>` placeholders                               | Constrains B: the `AR<n>` string is part of coordinate keys (`<contract>:AR0`) matched by the dev server and `slow-render-transform.ts:822,855`. **Do not renumber.** Only the page-side ref name changes.                                                             |
| DL#241 `$parent`                                          | Not involved in the bug (`__parentContext` wiring in the output is correct).                                                                                                                                                                                           |
| Shared `isComponentType` (`jay-type.ts:210`)              | Used elsewhere with the narrow meaning; don't widen it globally. Fix the call sites to use the ref-level predicate.                                                                                                                                                    |

Shared cause check (CLAUDE.md #5): DL#226 and B both stem from "ref name built from a non-unique local
name". This is the second instance, so B qualifies the name at the source instead of adding another
dedup backstop.

## Questions and Answers

**Q1. Should a nested region ref ever be a free ref of its parent region (`refs.outer.inner`)?**
A: No, not in this DL. That is DL#198 Q6 (deferred: needs component-inner-ref forwarding, removed in DL#196 §6).
Skipping it matches the DL#198 intent.

**Q2. For B, rename the placeholder (`AR<n>` → global counter) or only the page-side ref name?**
A: Only the page-side ref name. The placeholder is a cross-pipeline coordinate contract (DL#206). The page ref
name of an auto ref is internal; no author can write `refs.ar0` meaningfully.
**yoav:** sounds right.

**Q3. Should `AR<n>` refs be marked `autoRef: true` (today `!element.attributes.ref` is false because
assign-coordinates already set the attribute)?** ⚠️ Out of scope. It would drop them from the public Refs type,
which is probably right, but it touches type output for every page with ref-less regions. Note it and decide separately.
**yoav:** they should be auto. → In scope: `autoRef` = no ref attribute **or** an `AR<n>` placeholder.

**Q4. Does anything read the page ref name `ar0` at runtime (automation, dev server, editor)?** ⚠️ Assumed
no. Verify in Phase 2 by grepping `packages/*/*/lib` for `'ar[0-9]` / `refs.ar`. The first quick grep found none.
**yoav:** refs like `ar0` are auto and not in the contract, so no one reads them. ✅

## Design

**A.** In `jay-html-compile-refs.ts` export `isComponentRef` (already defined at `:31`). In both collectors:

```ts
// before
if (isComponentType(r.elementType)) continue; // shared predicate: misses JayTypeAlias
// after
if (isComponentRef(r)) continue; // same predicate the ref manager uses
```

**B.** A helper next to `AUTO_REF_PATTERN` (exported from `assign-coordinates.ts`):

```ts
/** Page-side ref name for a region. An AR<n> placeholder is per-contract, so qualify it with the contract. */
export function regionRefName(
  refAttr: string | undefined,
  contractName: string,
  gen: RefNameGenerator,
) {
  if (!refAttr) return gen.newAutoRefNameGenerator();
  return AUTO_REF_PATTERN.test(refAttr) ? `${contractName}-${refAttr}` : refAttr;
}
```

Used for `refOriginalName` at hydrate `:817` and element `:1007`. Expected output for onsko:

```js
const [refManager, [refLoginIndicatorAr0, refCartIndicatorAr0, refLoginIndicatorAr1, refCategoryProductsAr0, refSiteFooter]] = …
childCompHydrate(_HeadlessCategoryProducts3, …, refCategoryProductsAr0())   // no free-ref manager arg
```

Coordinate keys (`category-products:AR0`) are unchanged because they're computed from the attribute, not from
`refOriginalName` (element `:1053-1064`; hydrate uses `jay-coordinate-base`).

## Scope pre-mortem

| Not handled                                                           | Decision                                                           |
| --------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Free refs inside a nested region (`refs.outer.inner.x`)               | Deferred, DL#198 Q6                                                |
| `AR<n>` refs leaking into public Refs types (Q3)                      | Defer; own decision                                                |
| Validation that would catch "undeclared identifier in generated code" | Not done. User decision: it would work around this bug, not fix it |
| React target (`jay-html-compiler-react.ts`)                           | Check for the same collector; no free refs there today ⚠️          |

## Implementation Plan

1. **Red fixtures first** (`packages/compiler/compiler-jay-html/test/fixtures/contracts/`):
   - `page-with-nested-region`: ref-less `<jay:outer>` (contract with an `items` collection) containing
     ref-less `<jay:inner>` whose body has `forEach="$parent.items"` plus contract refs `container`/`next`.
     Expect: no free refs on outer, no `FreeRefManager`.
   - `page-with-auto-ref-regions`: two ref-less regions of **different** contracts, the second with a
     genuine free ref (`ref="dismiss"`). Expect: distinct page refs, and the free manager declared for the second.
   - Register both in `generate-element.test.ts` and `generate-element-hydrate.test.ts` (full `toEqual`
     against `generated-element.ts` / `generated-element-hydrate.ts`).
2. **Fix A** (two collector call sites + export).
3. **Fix B** (helper + two call sites). Update existing fixtures whose page ref names change (`ar0` →
   `<contract>Ar0`); review each diff is the rename only.
4. **Runtime check:** a hydrate test (existing harness used by `page-with-free-ref`) mounting the nested-region
   fixture over its server output, asserting no throw and that the inner region's `next` ref works.
5. **Live:** link the built compiler into `examples/jay-onsko-shop` and load `/` in headless Chromium: no
   `PAGEERROR`, gallery hooks (`--offset`, `data-gallery-state`) present on items.
6. `yarn confirm`.

## Verification criteria

- The onsko home page with the coverflow gallery hydrates: no page error, the gallery counter shows `01 / 04`,
  prev/next move the active item.
- New fixtures green. All existing compiler-jay-html, runtime and stack tests green; fixture diffs limited to
  the auto-ref rename.

## Trade-offs

- B changes generated page ref names for every page with ref-less regions (internal names only, but fixture
  churn). Accepted: it fixes the identity at the source rather than adding a third dedup layer (DL#226 shared cause).
- Using the ref-level predicate in the collectors couples them to `jay-html-compile-refs.ts`, which is the
  right owner (it is the module deciding comp vs element refs).

## Implementation Results

**Code** (`packages/compiler/compiler-jay-html/lib/jay-target/`):

- **A:** `jay-html-compile-refs.ts` exports `isComponentRef`; both free-ref collectors use it
  (`jay-html-compiler-hydrate.ts` and `jay-html-compiler.ts`; the shared `isComponentType` import is gone from both).
- **B + Q3:** `assign-coordinates.ts` adds `regionPageRef(refAttr, contractName, newAutoRefName)`. It returns
  `<contract>-AR<n>` (camelCased to `galleryAr0`) and `autoRef: true` for placeholders, the auto name and
  `autoRef: true` for no attribute, and the author's ref with `autoRef: false` otherwise. Both region sites use it.

**Tests:**

- Red first: the new compiler fixtures reproduced both defects before the fix. `page-with-auto-ref-regions`
  emitted `refAr0FreeRefManager` without declaring it (B); `page-with-nested-region` registered the gallery's
  `ar0` as a free ref of the shelf (A).
- New compiler fixtures `page-with-nested-region` and `page-with-auto-ref-regions` (element + hydrate).
- New dev-server fixture `5h-page-headless-nested-region` (real SSR, then hydrate in Playwright, with interactivity).
  It mirrors the onsko page: a ref-less widget, then a ref-less shelf with a free ref hosting a ref-less gallery over
  `$parent.products`. **Red without the fix** (lib stashed, rebuilt): "page loads without errors", "no hydration
  warnings", "DOM is correct after hydration" and "interactivity works" fail. Green with it.
- compiler-jay-html: 942 pass (including 4 new), 1 expected fail, 4 skipped. dev-server: 844/844 pass.

**Fixture churn** (reviewed; every diff is the `ar<n>` → `<contract>Ar<n>` rename, `ar<n>` dropping out of the
public `…ElementRefs` type (Q3), or prettier re-wrapping the longer names):

- compiler-jay-html: 12 fixture files across 7 folders.
- dev-server: 24 `expected-hydrate.ts`. `UPDATE_FIXTURES=1` also rewrites unrelated files (trailing newline in
  `expected-ssr.html`, `// @ts-ignore` indentation). Those were reverted, and only `expected-hydrate.ts` diffs touching `ar<n>`
  were kept.
- **Finding:** three dev-server fixtures (`8i`, `8j`, `8m`, a headless instance nested inside a headfull FS component)
  had defect A baked into their expected output: `['ar0']` free refs and a `refAr02FreeRefManager` the page drove for
  nothing. It didn't crash there only because the page had a single auto-ref, so B never dropped the declaration.

**Deviations:** none from the design. Q3 moved into scope per the answer. The React target has no free-ref collector, so
nothing changed there. The live onsko check (plan step 5) was not run. It needs the onsko project to consume this repo's
build; the `5h` fixture reproduces the same page shape.
