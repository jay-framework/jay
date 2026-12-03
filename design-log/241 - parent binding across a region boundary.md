# Design Log #241 — `$parent` binding across a region boundary

Status: **IMPLEMENTED (2026-12-03)** — see Implementation Results for deviations. Builds on DL#196 (validated inline composition) and DL#193
Capability A (`$parent`). Partially reverses DL#196's deletion of the DL#193 Phase 2a parent bridge;
see Prior Art for why this is not a DL#195 "second workaround".

## Decisions for the Implementer (TL;DR)

1. **A region body may bind the enclosing scope with `$parent.`.** Inside
   `<jay:product-gallery>…</jay:product-gallery>`, `{$parent.stockLabel}`, `forEach="$parent.images"`
   and `if="$parent.x"` resolve against the scope that contains the `<jay:X>` tag: the page, or the
   page `forEach` item when the region sits in a page `forEach`. Un-prefixed bindings still resolve
   against the region's own ViewState (DL#196 unchanged).
2. **Data only.** Refs in the region body stay region-scoped (DL#195 L2). Page-owned refs inside a
   region are DL#198 free refs: `refs.<region>.<ref>`, carrying the **region's** viewState, like any
   free ref. A page-contract ref placed inside a region body becomes a free ref. This is correct and
   gets **no** warning (Q8).
3. **The "not found" error teaches `$parent`.** When a binding fails in a region body or `forEach`
   scope but resolves in an enclosing scope, the validation message names the `$parent.` form (V1).
   The agent-kit documents `$parent` for both `forEach` and regions (Q9).
4. **Transport = restore the DL#193 Phase 2a bridge, unchanged in shape.** The compiler splices
   `__parentContext: vs` into the instance's `getProps` **only when** the region body has
   `parentDepth > 0`. `makeJayComponent` builds a synthetic parent `ConstructContext` from that prop
   and wires it as the root context's `.parent`. Reading the prop signal inside the reaction keeps it
   live. Code to restore: `git show 96e1c5555 -- packages/runtime/component/lib/component.ts
packages/runtime/runtime/lib/context.ts` (~60 lines).
5. **One level across the boundary in v1.** `$parent.$parent.x` that climbs _past_ the region's
   enclosing scope is a compile error (deferred). Inside the region's own `forEach`, `$parent.$parent.x`
   that lands on the enclosing scope is fine.
6. **Fix the pre-existing scope-switch getter bug first (independent of regions).** `forEach="$parent.x"`
   and `if="$parent.x"` are broken today even in a plain nested `forEach` (see G1).
7. **Phase classification is scope-aware.** Hydrate and server decide adopt/coordinate by looking up the
   _region's_ interactive paths, so `{$parent.fastField}` is classified static and never hydrated
   (G4). A `$parent` accessor must be classified against the scope it lands in.
8. **Reserved key `__parentContext`** (author never writes it; `__jay` precedent). It is stripped before
   the component's own `withProps` sees it, and never enters `__headlessInstances` or the
   up-serialized secure ViewState.

## Background

A product page owns `images` and `stockLabel`. A coded headless gallery owns only navigation
(`selectedIndex`, `prev`/`next`). The natural markup puts page data inside the region body:

```html
<jay:product-gallery ref="gallery">
  <span class="region-stock">{$parent.stockLabel}</span>
  <img forEach="$parent.images" trackBy="_id" src="{url}" alt="{alt}" />
  <button ref="prev">Prev</button><button ref="next">Next</button>
</jay:product-gallery>
```

DL#196 routes page data into a region through **props**. That does not fit here: contract props are
scalar only (`parseDataType`, `contract-parser.ts:79`: primitive / enum / recursive ref), so
`images[]` cannot be a prop. The gallery would have to re-fetch product media by id, duplicating the
page's data source.

Live example: `examples/jay-stack/smoke-test/src/pages/parent-binding-region/` (linked from the
smoke-test index).

## Problem — what happens today (traced, smoke-test dev server)

| #   | Gap                                                                                                                                                                                                                                                                                                                                                                                                | Evidence                                                                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| G0  | **Silent.** `jay-stack validate` passes and the compiler emits no validation error. The region body's `Variables` is parented to the page (`jay-html-compiler.ts:903`, hydrate `:641`), so `$parent.images` type-checks.                                                                                                                                                                           | ✅ ran `yarn validate`: passed                                                           |
| G1  | **Scope-switch getters are not widened (pre-existing, region-independent).** `forEach="$parent.tags"` compiles to `(vs) => _p1.tags` (free `_p1` → ReferenceError). `if="$parent.tags"` compiles to `(vs1, _p1) => …`, but the runtime calls `child.condition(newData)` with no chain (`element.ts:523`, `hydrate.ts:405,418`) → `_p1` undefined. Same for `getItems(newData)` (`element.ts:471`). | ✅ compiled a probe fixture (nested forEach + `if`); ✅ read runtime call sites          |
| G2  | **No parent at the instance root.** `withRootContext` / `withHydrationChildContext` create parent-less roots (`context.ts:344,377`; comment `context.ts:180` cites DL#84 isolation). Text leaves compile to `(vs, _p12) => _p12.stockLabel`, and `parentDataChain` returns `[]` → TypeError.                                                                                                       | ✅ dev-server element-target output for the example                                      |
| G3  | **No liveness.** `childComp` updates the instance with `getProps(t)` = `{}` (`element.ts:64`). A page-only change never re-runs the instance reaction, so `$parent` leaves would go stale even with a parent pointer.                                                                                                                                                                              | ✅ read `element.ts:62-64`, `hydrate.ts:685-686`                                         |
| G4  | **Wrong phase classification.** Hydrate classifies the region body against `buildInteractivePaths(headlessImport.contract)` (`jay-html-compiler-hydrate.ts:667`). `{$parent.stockLabel}` (page fast+interactive) is treated as static: no `adoptText`, and the server emits no `jay-coordinate` for it.                                                                                            | ✅ dev-server hydrate output has no adopt for the span; SSR span has no `jay-coordinate` |
| —   | **Works today:** SSR. The server target inlines the region and reads `vs.stockLabel` / `vs.images` lexically (DL#193 Phase 2c `lexicallyInScope`).                                                                                                                                                                                                                                                 | ✅ `GET /parent-binding-region/` renders product name, stock label, both images          |

## Prior Art / Adjacent Mechanisms

| Mechanism                                                   | Where                                                    | Solves / constrains                                                                                                                                                                        |
| ----------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `$parent` grammar + `Variables` climb (DL#193 Cap. A)       | `expression-compiler.ts:140`                             | **Solves** compile-time resolution already, including across the region (`Variables` parented to page).                                                                                    |
| `parentDataChain` + `dependsOnParent` gates (DL#193 Cap. A) | `context.ts:149`; `element.ts:467-505`; `hydrate.ts:509` | **Solves** liveness _inside_ one element tree. Does not cross a component boundary.                                                                                                        |
| `__parentContext` prop + synthetic parent (DL#193 Phase 2a) | deleted in `96e1c5555`                                   | **Solves G2+G3 exactly.** It was verified on element, hydrate and secure (`parent-context.test.ts`, MainSandbox fixture) and deleted only because its consumer (`<override>`) was retired. |
| DL#196 props channel                                        | `normalizeAndResolveInstanceProps`, DL#189/#190          | **Null hypothesis — fails:** props are scalar-only; arrays/sub-contracts cannot cross.                                                                                                     |
| DL#196 Q12 / §7 `page-scope` pass-through                   | DL#196                                                   | Was the deferred direction for page bindings in a region. **Superseded for bindings** by this DL; the ref half is DL#198.                                                                  |
| DL#198 free refs                                            | `jay-html-compile-refs.ts:748`                           | Orthogonal: page-owned _refs_ in a region. Unaffected.                                                                                                                                     |

**DL#195 tripwire (CLAUDE.md #5).** The shared obstacle is the same seam DL#195 names: the
parent-less component root. DL#195's cost was dominated by **refs** (L2, forwarding, re-basing,
provenance, slots), not data; the data bridge was ~36 lines (DL#195 inventory). This DL restores
**only the data bridge**, with an author-facing trigger (`$parent`) instead of the retired
`<override>` pragma. It adds no ref machinery. It is therefore a reuse of a proven primitive, not a
second workaround.

**Null hypothesis for each piece:**

- _New syntax?_ No. `$parent` already exists.
- _New runtime?_ No. Restore the deleted Phase 2a seam as it was.
- _Back-pointer to the real page context instead of a prop?_ Rejected in DL#193 (trace at
  "Why the earlier back-pointer route was wrong"). The page root context is never updated in place,
  and the props channel is the only reactive cross-boundary path. Still true: `childComp` does not
  update its captured context.

## Questions and Answers

**Q1. Does this break DL#84 isolation?** Only opt-in and only at the usage site: the page author
writes `$parent` in markup the page owns (the flattened body is page-owned per DL#196). The coded
component never sees `__parentContext` (stripped before `withProps`), so component code stays
isolated.

**Q2. Region inside a page `forEach`?** `getProps` runs in the item scope, so `__parentContext: vs1`
is the item. `$parent.x` is the item field, which matches the lexical meaning of `$parent`. ✅ fits
the existing compile model, since `getProps` is emitted with the current scope var
(`jay-html-compiler.ts:858`; hydrate `:898`).

**Q3. Why one level only?** The synthetic parent is a lone context with no chain. Supporting
`$parent.$parent` across the boundary means shipping a chain (`[vs, ...parentDataChain]`) through the
prop. **Deferred:** compile error `"$parent across a region boundary reaches only the enclosing
scope"`.

**Q4. Cost of re-running the coded component's reaction on every enclosing-scope change?** The
reaction re-materializes the ViewState. Leaf gate 3 (DOM-write compare) suppresses no-op writes. It
is emitted only when `parentDepth > 0`. Acceptable.

**Q5. Server / slow render?** Server already works lexically (G-table). Slow render leaves
`{$parent.x}` inside regions unresolved, and the server resolves it at request time. Correct; no
change. ⚠️ assumed: slow-phase `$parent` fields need no `jay-coordinate`, same as slow page fields.

**Q6. Secure (main-sandbox)?** DL#193 Phase 2a Deviation 3: the `makeJayComponent` seam serves the
sandbox component-bridge too, and the prop is computed locally on each side (no wire bytes). ⚠️
assumed still true after DL#196/#198; **re-verify** with a MainSandbox fixture.

**Q7. Should `__parentContext` ride `__headlessInstances`?** No. It is computed client-side from
`getProps`. The server inlines lexically.

**Q8. Parent refs — is there a ref form of `$parent`?** No. A page ref inside a region body is a
DL#198 free ref (`refs.gallery.restock`), and its events carry the gallery's viewState, as with any
free ref. Probe (smoke-test): the page contract's `restock` moved into the region → generated
`PageElementRefs.gallery.restock`. `validate` passes, and `page.ts` gets a TS error for
`refs.restock`. **Decision (yoav): this is correct behaviour; no warning.** Documented in the
agent-kit instead.

**Q9. Why do agents miss `$parent`?** ✅ `$parent` appears 0 times in `agent-kit-template/`.
`designer/jay-html-components.md` says "Inside `<jay:...>`, bindings resolve to that instance's
contract tags (not the parent)" with no escape hatch. Forgetting the prefix yields only
`the data field [stockLabel] not found in Jay data` (probe), with no hint. Agents in the AIditor
project missed it twice. **Decision:** fix the message (V1) and the docs (D1–D3).

## Design

```mermaid
flowchart LR
  P[page scope vs] -- "getProps: __parentContext: vs" --> CC[childComp / childCompHydrate]
  CC -- props.update --> R[instance reaction<br/>reads __parentContext signal]
  R -- "synthetic.update(v)" --> S[synthetic parent ctx]
  R -- "element.update(fresh vs)" --> E[region body leaves]
  S -. "parentDataChain → _p1" .-> E
```

### 1. Compiler — scope-switch getters (G1, all client targets)

- `renderForEach` / hydrate equivalent: render the collection accessor through the same widened
  closure builder used for text/attrs (`expression-parser.pegjs:146`), i.e.
  `(vs, _p1) => _p1.images` when `parentDepth > 0`.
- Runtime: `mkUpdateCollection` calls `child.getItems(newData, ...parentDataChain(parentContext))`
  (`element.ts:471`). `mkUpdateCondition` calls `child.condition(newData, ...parentDataChain(context))`
  (`element.ts:523`), and the same at `hydrate.ts:405,418` and in `hydrateForEach`.

### 2. Compiler — splice `__parentContext` (G2/G3 trigger)

In `renderHeadlessInstance` (`jay-html-compiler.ts:867`) and the hydrate analog, when
`inlineBody.parentDepth > 0`, emit `getProps` as `(vs) => ({ ...props, __parentContext: vs })`.
Emit an error when the body's residual depth is > 1 (Q3).

### 3. Runtime — restore the Phase 2a seam (G2/G3)

As deleted in `96e1c5555`: `withSyntheticParentContext` + consume in `withRootContext` /
`withHydrationChildContext` (`context.ts`), and `PARENT_CONTEXT_PROP` handling in `makeJayComponent`
(`component.ts:144,172-181`). Addition: strip `__parentContext` from the props the component core
receives.

### 4. Compiler — scope-aware phase classification (G4)

Hydrate (`jay-html-compiler-hydrate.ts:667`) and the server's coordinate decision: a `$parent.<path>`
binding in a region body is interactive iff `<path>` is in the **enclosing** scope's interactive
paths. Keep the enclosing context's `interactivePaths` on the child context (e.g.
`parentInteractivePaths`) and consult it when the accessor's `parentLevel > 0`.

### 5. Validation message — V1

Where the accessor resolver reports `the data field [x] not found in Jay data`
(`expression-compiler.ts` `resolveAccessor`): before emitting, walk `this.parent` scopes. If `x...`
resolves at ancestor level N, append the fix: `` — `x` is not in this scope but exists N level(s) up;
use `{$parent.x}` `` (`$parent.` repeated N times; within a region, the enclosing page/item). It
covers both the `forEach` case and the region case, because the region body's `Variables` is parented
to the page.

### 6. Agent-kit docs

- **D1** `designer/jay-html-template-syntax.md`: `$parent` section (forEach scope, chaining, root error).
- **D2** `designer/jay-html-components.md`: fix the misleading line; add "Binding page data inside a
  region (`$parent`)" and "Page refs inside a region (free refs)".
- **D3** `developer/page-components.md`: wiring `refs.<region>.<freeRef>`; events carry the region's
  viewState.

## Scope pre-mortem — not handled

| Gap                                                           | Decision                                                        |
| ------------------------------------------------------------- | --------------------------------------------------------------- |
| `$parent.$parent` past the region's enclosing scope           | Defer; compile error (Q3)                                       |
| Page-owned refs in a region body                              | DL#198                                                          |
| `$parent` inside nested regions (region in region → page)     | Covered for one hop per boundary; two-hop = Q3 deferral         |
| React target (`jay-4-react`)                                  | Out of scope; no headless regions there                         |
| Validator rule for `$parent` phase mismatch (slow-prop style) | Not needed: `$parent` is a binding, not a prop; no phase hazard |

## Implementation Plan

1. **G1 fixtures + fix** — `collections/foreach-parent-collection` (forEach + `if` over `$parent`),
   element + hydrate + server targets; runtime `getItems`/`condition` chain. Runtime unit tests in
   `runtime/test`.
2. **Restore Phase 2a runtime** + port `parent-context.test.ts` (live update when only
   `__parentContext` changes).
3. **Compiler splice** — fixture `components/headless-instance-parent-binding` (text, attr, `if`,
   `forEach` over `$parent`; region inside page `forEach`). Element, hydrate, server and MainSandbox
   targets. Depth-2 error fixture.
4. **G4 classification** — hydrate fixture expects `adoptText` for `{$parent.fastField}`; server
   emits `jay-coordinate`.
5. **Smoke test** — `/parent-binding-region/` SSR assertions (dev + production). Check the client
   manually (restock button updates the region's stock label).
6. **V1 message** — fixture tests: region body `{stockLabel}` and nested-forEach `{listTitle}` both
   suggest `$parent.`.
7. **Docs** — D1–D3 (Design §6).

## Verification criteria

- The smoke-test page hydrates with no console error. Clicking **Restock** updates both the page
  `<p class="stock">` and the region's `<span class="region-stock">`. Prev/Next update `Selected N`.
- Generated element/hydrate code has no free `_p1`. Every `$parent` closure is widened and supplied.
- `$parent` at the page root still errors (`basics/parent-at-root`). Depth-2 across a region errors.
- The secure MainSandbox fixture compiles with `[]` validations, and the bridge carries no
  `__parentContext` patch.

## Trade-offs

- **+** No new syntax. Reuses proven, deleted code. Fixes a latent `$parent` bug (G1) on the way.
- **+** Lets a design-system region show page collections without scalar-only props.
- **−** Reintroduces a reserved prop and a module-global handoff (`pendingSyntheticParent`) that
  DL#196 subtracted.
- **−** The coded component's reaction re-runs on enclosing-scope changes when `$parent` is used.
- **−** Region bodies become less portable: a body that uses `$parent` depends on the page's shape.
  `jay-stack sync` still treats it as an override facet (DL#196), so drift reporting is unchanged.

## Implementation Results (2026-12-03)

All plan steps done. Tests: `runtime` 306 ✓ (3 skipped), `component` 61 ✓, `secure` 106 ✓,
`stack-client-runtime` 35 ✓, `compiler-jay-html` 794 ✓ (4 skipped), `stack-server-runtime` 205 ✓,
`stack-cli` 232 ✓, smoke-test 96/96 ✓. `compiler-jay-html` `tsc` (incl. fixtures) clean.

**Live verification (headless Chromium via Playwright, smoke-test dev server).**
`/parent-binding-region/` hydrates with no console errors or warnings. Restock ×2 updates both the page
`p.stock` and the region's `{$parent.stockLabel}` (3 → 5). Next updates the region's own `selectedIndex`.
Both `$parent.images` items render. Every coordinate the hydrate script adopts exists in the SSR HTML.

### What shipped, per gap

| Gap    | Change                                                                                                                                                                                                                                                     |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1     | Runtime: `getItems`, `condition` and the `withData` accessor receive `...parentDataChain(ctx)` (`element.ts`, `hydrate.ts`). Compiler: forEach getters widened via `parentParamList` (element + hydrate). Fixture `collections/foreach-parent-collection`. |
| G2/G3  | Restored the `96e1c5555` seam: `withSyntheticParentContext` + consume in `withRootContext` / `withHydrationChildContext`; `PARENT_CONTEXT_PROP` in `makeJayComponent`. Test `component/test/parent-context.test.ts` restored.                              |
| splice | `renderChildCompProps(…, parentContextVar)` adds `__parentContext: <scopeVar>` when the region body's `parentDepth > 0` (element + hydrate; hydrate uses max(adopt, create) depth). Depth > 1 → `regionParentDepthValidations` error.                      |
| G4     | `referencesParentScope` in `jay-html-compiler-phase.ts`: any `$parent` text/condition is interactive (server coordinates + hydrate adoption stay in sync).                                                                                                 |
| V1     | `Variables.enclosingScopeHint`: "not found" and forEach "failed to resolve" errors append `— it is defined in the enclosing scope; reach it with $parent.x`.                                                                                               |
| D1–D3  | `designer/jay-html-template-syntax.md` (`$parent` section + error row), `designer/jay-html-components.md` (region `$parent` + free refs; fixed the misleading line), `developer/page-components.md` (free-ref wiring).                                     |

Fixtures: `contracts/page-with-region-parent-binding` (text, attr, `if`, `forEach` over `$parent`; region in a
page `forEach` → `__parentContext: vs1`), `…-too-deep` (error), `…-missing-parent` (V1 messages).

### Deviations from the design

1. **G4 is conservative, not scope-aware.** Design §4 proposed per-scope interactive path sets. Instead,
   every `$parent` binding/condition is classified interactive. Reason: the path sets are flat, name-based
   sets, so mapping a climb to the right set needs new plumbing; adopting a static value is harmless. It
   also routes `if="$parent.x"` through `hydrateConditional`. The static guard (`parseServerCondition`)
   threw `UnsupportedServerParentBindingError` for `$parent` (pre-existing, also inside a plain page
   forEach).
2. **`__parentContext` is not stripped in `makeJayComponent`** (TL;DR #7). The props proxy needs the key
   to create the reactive signal the reaction reads. It _is_ stripped where it would leak into a ViewState:
   the no-code passthrough echo (`makePassthroughHeadlessInstanceComponent`, `withoutParentContext`).
3. **Typed closure params (new).** `$parent` closures now emit `(vs1: Item, _p1: Page) => …` instead of
   `(vs1, _p1) => …`. With extra positional params TS loses contextual inference
   (`adoptText(coord, (vs2, _p1) => vs2.label)` → `unknown`, caught by fixture `tsc`). Golden churn
   limited to the three `$parent` collections fixtures + 4 unit-test strings.
4. **forEach getter param = the scope var** (`(vs1: Item, _p1: Page) => _p1.tags`). Before, it was the
   accessor's `rootVar`, which for `$parent` is the ancestor's var.
5. **Hydrate validations deduplicated** — a forEach/conditional region compiles an adopt and a create
   body, so a body diagnostic was reported twice.
6. **Server target: no change needed** (lexical resolution, DL#193 Phase 2c).

### Not verified / found along the way

- ⚠️ **Secure (Q6) not re-verified by fixture.** The MainSandbox golden for the region fixture was
  dropped. Sandbox output for headless-region imports (`./gallery/gallery?jay-mainSandbox`) lacks the
  `// @ts-expect-error` the compiler adds for headfull imports, so the fixture fails `tsc`. Pre-existing
  and unrelated to `$parent`; no region fixture had a sandbox golden before. The DL#193 Deviation 3 claim
  (single `makeJayComponent` seam) still holds by code reading.
- **Pre-existing hydrate gap:** a forEach item root with only dynamic text and no attrs/ref
  (`<span forEach="tags">{label}</span>`) gets `adoptItem = () => []`, so its text is not adopted. Out of
  scope; the G1 fixture wraps the text in a child element.
- **Pre-existing build break:** root `yarn build` aborts at
  `examples/jay-context/scrum-board-with-context` `definitions` (`failed to find exported member
TaskViewState`). Reproduced with the HEAD compiler, so not caused by this change.

### Follow-up — forEach item root text adoption (2026-12-03)

Fixed the pre-existing hydrate gap noted above. When a forEach item root holds dynamic text directly
(`<span forEach="tags">{label}</span>`, with or without dynamic attrs, or mixed with element children), the
item is now rendered through `renderHydrateElementContent`, the regular element path that adopts text at
element level. Before, every child node was rendered on its own and a bare text node emitted nothing
(`adoptItem = () => []`). Fixture `collections/foreach-text-item` (element / hydrate / server). Runtime test
in `hydrate-for-each.test.ts`: item root text adopted, updated in place, node identity kept.
Two goldens corrected: `foreach-parent-binding-grandparent` (the `{$parent.$parent.title}` cell was never
adopted) and `boolean-attributes-headless` (`<option>{label}</option>`). compiler-jay-html 797 ✓,
smoke 96/96 ✓.

**Still open (separate, runtime-level):** dynamic text that sits beside an **interactive** child
(`<p>{label} <i if="flag">!</i></p>`, in a forEach item or any element) is not adopted. The
`adoptDynamicElement` child list has slots for element children only. Fixing it needs text slots in the
Kindergarten adoption (runtime), not just compiler routing.
