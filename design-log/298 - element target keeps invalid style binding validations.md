# 298 - element target keeps invalid style binding validations

**Status:** [Implemented]
**Package:** `@jay-framework/compiler-jay-html` (jay target: element + hydrate)
**Related:** DL#253 (server target invalid binding validations) — this log closes the element-side gap that #253 recorded as an `it.fails` test.

## Decisions for the Implementer (TL;DR)

1. **Root cause:** `renderStyleAttribute` (`lib/jay-target/jay-html-compiler.ts:193-216`) destructures `{ declarations, hasDynamic }` from `parseStyleDeclarations`. On a grammar failure that call returns the `styleDeclarations` fallback **RenderFragment** (`'[]'` + validations), not a `StyleDeclarations`. `hasDynamic` is `undefined`, so the static `cssText` branch runs and builds a **new** fragment with no validations. The parse error is lost.
2. **Fix in one place:** in `renderStyleAttribute`, check the parse result with the existing `validationsOf` helper (`lib/expressions/expression-compiler.ts:638`). If it has validations, return `new RenderFragment('', Imports.none(), validations)` — no `style` output, validations kept. `RenderFragment.merge` already skips empty `rendered` and concatenates validations (`compiler-shared/lib/render-fragment.ts:293-313`), so the attribute list stays well-formed.
3. **Hydrate: one shared cause, one structural rule.** The hydrate walker drops validations wherever a fragment is filtered or rebuilt without them (see _Hydrate drop points_ below; probe-verified ✅). Fix it with three rules, not per-site patches:
   (a) **`renderDynamicAttributes` (`jay-html-compiler.ts:262-341`) keeps every attribute fragment that carries validations** — today each of its six branches pushes only on an import: style (`:272-279`, `da`/`dp`), class (`:280-288`, `da`), property (`:289-297`, `dp`), boolean-property (`:298-309`, `dp`), boolean-attribute (`:310-323`, `ba`), generic else (`:324-332`, `da`). Add `validations.length > 0 ||` to all six, so invalid style, class, property, boolean and plain attribute bindings stop vanishing (probe D: `class` 0 hydrate validations).
   (b) **`mergeHydrateFragments` (`jay-html-compiler-hydrate.ts:123-130`) keeps the validations of the fragments it filters out** for empty `rendered`. That one edit fixes every parent merge (`:1211, :1404, :1436, :490, :720`). The same filter-by-`rendered` exists in the `adoptDynamicElement` child loop (`:1251` interactive child, `:1302` static/component child → `STATIC` else-branch): both must push `frag.validations` even when `rendered` is empty.
   (c) **One exit for an element's own attribute validations.** Rename today's body to `renderHydrateElementBody(element, attributes, context, renderContext, coordinateOverride, forceAdopt)` (takes the already computed `attributes`, no longer calls `renderDynamicAttributes` at `:1111`). `renderHydrateElementContent` becomes a thin wrapper: compute `attributes`, call the body, return `RenderFragment.merge(new RenderFragment('', Imports.none(), attributes.validations), body)`. Remove `attributes.validations` from the four returns that include it today (`:1326` adoptDynamicElement, `:1343` html-content, `:1365-1367` text+ref, `:1425` dynamic attrs), so every return path — including the two that miss it today, `:1376-1383` simple `adoptText` (probe D and the root fixture) and `:1209-1214` `!needsAdoption`, plus `:1436-1445` ref/forceAdopt fallback — gets it exactly once, and a future return path cannot miss it. Why not double-counted: the body never reads `attributes.validations` after the removals (grep `attributes.validations` in the body must return 0 hits), and the only other place that computes attributes for an element is `hydrateForEach`'s `itemAttrs` (`:371`), whose validations are already not merged. ⚠️ assumed: `RenderFragment.merge` with an empty-rendered left side keeps the right side's `rendered`, imports, refs and `parentDepth` unchanged — verify in Phase 2 step 0 (`render-fragment.ts:293-313`); if not, the wrapper builds `new RenderFragment(body.rendered, body.imports, [...attributes.validations, ...body.validations], body.refs, body.<5th>, body.parentDepth)` instead.
   **Create bodies are the single source inside forEach/if.** `hydrateForEach` (`:563-567`) and the interactive conditional (`:269-273`) already merge `createElement.validations` — the element-target create body covers the whole subtree, including the item root's attributes (probe E/F ✅). Callers of the wrapper there (`:480` forEach item, `:235` interactive conditional) now get the item root's attribute validations too, so those two sites must take subtree validations from `createElement` only (drop `itemContent.validations` / `childContent.validations`). Do not add `itemAttrs.validations`. The **non-interactive conditional** (`:303-323`) has no create body, so it keeps `childContent.validations` (`:322`); and when its `adoption` is empty it currently returns nothing — it must still return `new RenderFragment('', Imports.none(), [...renderedCondition.validations, ...childContent.validations])` so a static conditional child's invalid binding survives. The other wrapper callers (`:606` plain element, `:701` inline body, `:1289` wrapped child, `:1515`) have no create body and keep what they get.

4. **No change** to `parseStyleDeclarations`' signature, the grammar, the message text, or the server target. The element message is already the one the server copies (DL#253 `elementParseForAttribute`, `jay-html-compiler-server.ts:1164-1171`), so parity follows.
5. **Tests red first:** flip the `it.fails` in `test/jay-target/generate-server-element.test.ts` (line 131) to `it`; add an element-target test; add the hydrate tests listed in Verification 3 (nested static element, root with `ref`, ref-only fallback, adopted element, forEach text/non-text item roots, no-duplicate cases), each naming the branch it hits, so the fix cannot pass false-green through one path alone.
6. **jay-feedback:** this _is_ a validation fix (an existing deterministic check now reaches the client compile and `jay-stack validate` via the element target). No new agent-kit guide. Recorded below.
7. **CHANGELOG:** one `Fix (DL#298)` line under `## Unreleased` in `packages/compiler/compiler-jay-html/CHANGELOG.md`. No version bump.

## Background

The jay-html compiler has several targets that compile the same template: element (client `render`), hydrate (client attach to SSR DOM), server (SSR string). Invalid binding expressions are reported as **validations** on the returned `WithValidations`; a non-empty list fails the compile in the build and in `jay-stack validate`.

`doParse` (`expression-compiler.ts:470-485`) never throws for binding rules: on a parse error it returns a rule-specific fallback from `getFallbackForRule` that carries the message. For `styleDeclarations` that fallback is `new RenderFragment('[]', Imports.none(), validations)` (`expression-compiler.ts:458-459`) ✅ (read). But `parseStyleDeclarations` is typed `StyleDeclarations` (`expression-compiler.ts:767-769`) ✅ — a type lie that DL#253 already documented and worked around on the server side with `validationsOf` (`expression-compiler.ts:634-640`) ✅.

DL#253 made the server target report invalid bindings with the element target's message and added the fixture `test/fixtures/basics/invalid-style-binding/invalid-style-binding.jay-html` (`<div style="color: {title ^= 'x'}">`) ✅. It found the element target silent on that fixture and left an `it.fails` test as the record ♻️ (DL#253; re-verified below).

## Problem

A page with an invalid `style` binding:

- **server target:** 1 validation `Failed to parse expression [color: {title ^= 'x'}] …`, empty output ✅ (passing test "reports an invalid style binding as a validation with no output").
- **element target:** 0 validations; emits `style: {cssText: 'color: {title ^= \'x\'}'}` ✅ (code path read; `it.fails` test is an _expected fail_ when run: `1 expected fail` in the vitest run of `generate-server-element.test.ts`, 2026-12-28).
- **hydrate target:** 0 validations outside forEach/if create bodies ✅ (probe, below). Drop points, all the same cause — a fragment is filtered or rebuilt without its validations:
  1. `renderDynamicAttributes` pushes only `da`/`dp`/`ba` fragments (`jay-html-compiler.ts:272-300`), so every invalid attribute binding (style, class, property, boolean) is dropped before hydrate sees it.
  2. `mergeHydrateFragments` filters fragments with empty `rendered` (`jay-html-compiler-hydrate.ts:123-130`), dropping their validations at every parent merge (`:1211, :1404, :1436, :490, :720`). A static nested element returns an empty-rendered fragment, so even once it carries validations they vanish here.
  3. `renderHydrateElementContent` `!needsAdoption` branch (`:1209-1214`) returns only the children merge — no `attributes.validations`.
  4. Ref/forceAdopt fallback (`:1436-1445`) merges `childFragments` and `renderedRef` validations but not `attributes.validations`.
  5. Simple text adoption, no ref (`:1374-1383`, `textFragment && !hasDynamicAttrs`) returns only `textFragment.validations`. Probe D and the existing root fixture `basics/invalid-style-binding` land here ✅ (code read: root `forceAdopt` is not checked on this path).
  6. `adoptDynamicElement` child loop and the non-interactive conditional drop validations of children with empty `rendered` (`:1251`, `:1302`, `:309-325`).
     Inside forEach/if the element-target create body (`createElement`, `:563-567`, `:269-273`) already reports the subtree, so those cases report once today ✅ (probe E, F, H, I, J).

#### ⚠️ Correction (review round 2)

The earlier claim "the adopt paths already merge `attributes.validations` (`:1326, 1343, 1367, 1425`)" missed the ref/forceAdopt fallback at `:1436-1445`, which drops them. It also missed that `renderDynamicAttributes` drops the fragment before any adopt path runs, and that `mergeHydrateFragments` drops validations of filtered fragments. The earlier plan to add `itemAttrs.validations` to `hydrateForEach` would double-report: `createElement` already carries them (probe E/F ✅).

#### ⚠️ Correction (review round 3)

Rule (c) listed return paths one by one and missed the simple `adoptText` return (`:1374-1383`) — the third enumeration miss. Rule (c) is now a single exit (wrapper), not a list. Probe D was mislabelled "adopt via text `:1350`"; it is simple `adoptText`.

#### Probe evidence (current code, 2026-12-28)

Scratch vitest (not committed) compiling pages with an invalid `class` binding (`{title ^= 'x'}`) — `class` hits the same hydrate path the fixed `style` will (drop point 1) and is reported by the element target today — plus one `style` case:

| Case                                                        | Hydrate branch                       | element | hydrate                  |
| ----------------------------------------------------------- | ------------------------------------ | ------- | ------------------------ |
| A sole `<div class=…>static</div>` under body               | root, forceAdopt fallback `:1436`    | 1       | **0**                    |
| B `<div><p class=…>static</p></div>`                        | `p`: `!needsAdoption` `:1209`        | 1       | **0**                    |
| B2 as B + `<span>{title}</span>` sibling                    | `p`: `!needsAdoption`                | 1       | **0**                    |
| C `<div><p ref="pp" class=…>static</p></div>`               | `p`: ref fallback `:1436`            | 1       | **0**                    |
| D `<div><p class=…>{title}</p></div>`                       | `p`: simple `adoptText` `:1374-1383` | 1       | **0**                    |
| E forEach `<li class=…><b>x</b></li>`                       | item root, non-text                  | 1       | 1 (from `createElement`) |
| F forEach `<li class=…>{name}</li>`                         | item root, text `:480`               | 1       | 1 (from `createElement`) |
| G `<div><p style="color: {title ^= 'x'}">{title}</p></div>` | adopt via text                       | 0       | 0                        |
| H forEach item, nested `<b>{name ^= 'x'}</b>`               | nested text                          | 1       | 1                        |
| I `if` child, nested `<b>{title ^= 'x'}</b>`                | nested text                          | 1       | 1                        |
| J forEach item, nested `<b class=…>{name}</b>`              | nested adopt                         | 1       | 1                        |
| K `<div><b>{title ^= 'x'}</b></div>`                        | adopt text                           | 1       | 1                        |

A–D show drop points 1–4 ✅. E/F/H/I/J show create bodies already report once ✅ — after rule (b) the adopt walk would report these too, hence the "create body is the single source" rule.

So the client compile passes and only SSR fails — the error shows up late and only in one target, and a client-only consumer never sees it.

## Prior Art / Adjacent Mechanisms

- **DL#253 `validationsOf`** — the existing helper that reads validations from a possibly-fallback parse result. Reused as-is (null hypothesis: no new type or API needed).
- **Other attributes in `renderAttributes`** (`jay-html-compiler.ts:218-254`): `class` and plain attributes use `parseAttributeBinding`, which returns a `RenderFragment` whose validations flow through `.map(...)` ✅ (`.map` keeps validations). Only `style` destructures and rebuilds, so only `style` loses them ✅.
- **`inject-dev-markers.ts:154`** calls `parseStyleDeclarations(...).hasDynamic === true` as a pure query; on failure it answers `false`. It reports no validations by design (dev markers are not a validation surface). Out of scope.
- **React target** (`react-target/jay-html-compiler-react.ts:122-124`) turns `style` into an object with `style-to-object` and has no binding grammar here. Out of scope.
- **Adjacent efforts, by concept only:** deduplicating identical element+server messages in `jay-stack validate`, and the server target reporting every invalid binding plus unknown-field bindings. Not designed here. After this fix, `jay-stack validate` may see the style message from both the element and server compiles; collapsing that is the dedupe concern, not this log's.

## Q&A

- **Q: Fix `parseStyleDeclarations` to throw or to return a union type instead?** A: No. Retyping to `StyleDeclarations | RenderFragment` would be more honest but touches the server target and `inject-dev-markers`, for no behaviour gain. Keep the DL#253 pattern; one call site check with `validationsOf`.
- **Q: What should the element output be on failure — the old `cssText` or nothing?** A: Nothing (empty fragment). The file fails compilation anyway; emitting raw `{…}` text as CSS is meaningless, and it matches the server's "no output" stance for the binding. Siblings render normally.
- **Q: Should the message match the server's exactly?** A: Yes — it is the same `buildParseFailureMessage` string; the flipped test asserts `toEqual`.
- **Q: Other element paths losing fragment validations the same way?** A: Searched `renderAttributes`/`renderDynamicAttributes`; only the style branch destructures a parse result. Text, class, attribute, condition, forEach paths merge validations explicitly (`jay-html-compiler.ts:637, 661, 833, 866, …`) ✅. Nothing else in scope.
- **Q: Did the hydrate audit find more drop points than first planned?** A: Yes (review round 2 + probe). Besides the style push and the static branch: the ref/forceAdopt fallback, `mergeHydrateFragments`' filter, and `renderDynamicAttributes` dropping every import-less attribute kind. Several per-site patches for one cause tripped the tripwire, so the hydrate fix is the three structural rules in TL;DR 3. Rule (a) also fixes invalid `class`/property/boolean bindings in hydrate — same cause, no extra code.

## Design

`lib/jay-target/jay-html-compiler.ts`, `renderStyleAttribute`:

```ts
function renderStyleAttribute(styleString: string, variables: Variables): RenderFragment {
  const parsed = parseStyleDeclarations(styleString, variables);
  const parseValidations = validationsOf(parsed);
  if (parseValidations.length > 0) return new RenderFragment('', Imports.none(), parseValidations);
  const { declarations, hasDynamic } = parsed;
  // …unchanged…
}
```

Import `validationsOf` from `../expressions/expression-compiler` (already exported) ✅.

**Shared cause (named per the tripwire):** the hydrate walker treats "renders nothing" as "has nothing to say" — it filters or rebuilds fragments by `rendered`, and validations ride along only by accident. Rule: _a fragment's validations survive regardless of its `rendered`; each element adds its own attribute validations exactly once; inside forEach/if the create body is the one source for the subtree._

`renderDynamicAttributes` (`jay-html-compiler.ts`): for every attribute branch, push the fragment when it has validations as well as when it has the dynamic import. The style branch:

```ts
if (
  styleFragment.validations.length > 0 ||
  styleFragment.imports.has(Import.dynamicAttribute) ||
  styleFragment.imports.has(Import.dynamicProperty)
)
  renderedAttributes.push(styleFragment);
```

(same `validations.length > 0 ||` for all six branches: style, class, property, boolean-property, boolean-attribute, generic else). An empty-rendered fragment in the list is skipped by `RenderFragment.merge` ✅ (`render-fragment.ts:293-313`). ⚠️ assumed: `renderDynamicAttributes` joins via `RenderFragment.merge` and so does not emit a stray `, ` — check in Phase 2 step 0. Note: `hasDynamicAttrs` (`hydrate.ts:1112`) is import-based, so an invalid-only attribute does not force adoption.

`mergeHydrateFragments` (`jay-html-compiler-hydrate.ts:123-130`):

```ts
function mergeHydrateFragments(fragments: RenderFragment[], combinator: string): RenderFragment {
  const rendered = fragments.filter((f) => f.rendered.trim().length > 0);
  const droppedValidations = fragments
    .filter((f) => f.rendered.trim().length === 0)
    .flatMap((f) => f.validations);
  return rendered.reduce(
    (prev, curr) => RenderFragment.merge(prev, curr, combinator),
    new RenderFragment('', Imports.none(), droppedValidations),
  );
}
```

`renderHydrateElementContent` (single exit, rule c):

```ts
function renderHydrateElementContent(
  element,
  context,
  renderContext,
  coordinateOverride,
  forceAdopt = false,
): RenderFragment {
  const attributes = renderDynamicAttributes(element, renderContext);
  const body = renderHydrateElementBody(
    element,
    attributes,
    context,
    renderContext,
    coordinateOverride,
    forceAdopt,
  );
  return RenderFragment.merge(new RenderFragment('', Imports.none(), attributes.validations), body);
}
// renderHydrateElementBody = today's body, minus `...attributes.validations` at :1326, :1343, :1365-1367, :1425.
```

forEach (`:563-567`) and conditional (`:269-273`): keep `createElement.validations` and the forEach/condition expression validations; stop adding `itemContent.validations` / `childContent.validations` (the create body compiles the same subtree with the element target, which after Phase 1 reports everything the adopt walk can). No `itemAttrs.validations`.

## Verification Criteria

1. `generate-server-element.test.ts` "reports the same invalid style binding validation in the element target" runs as `it` and passes: element validations length 1, equal to server's.
2. New element test (`generate-element.test.ts`): `basics/invalid-style-binding` → exactly 1 validation matching `/^Failed to parse expression \[color: \{title \^= 'x'\}\]/`, and the prettified output `toEqual`s a new hand-written `test/fixtures/basics/invalid-style-binding/generated-element.ts` (full file: imports, ViewState/Refs/Contract types, `render` boilerplate, matching the sibling `basics/*/generated-element.ts` fixtures; the div has no `style` entry), written before running the code — no `toContain` on code, per repo rules.
3. New hydrate tests (`generate-element-hydrate.test.ts`). Fixture convention follows the existing invalid fixtures (`basics/invalid-class-binding`, `basics/invalid-style-binding`): a folder with only the `.jay-html`, tests assert `validations` (no `generated-element-hydrate.ts` file). Each asserts exactly 1 validation matching `/^Failed to parse expression \[color: \{… \^= 'x'\}\]/`; each red before Phase 2:
   - nested static → `!needsAdoption` (`:1209`) + `mergeHydrateFragments` filter: `basics/invalid-style-binding-static` = `<div><p style="color: {title ^= 'x'}">static</p></div>` (probe B);
   - root with ref, no dynamic text → forceAdopt/ref fallback (`:1436`): `basics/invalid-style-binding-root-ref` = sole `<div ref="box" style="color: {title ^= 'x'}">static</div>` (probe A/C);
   - root, simple `adoptText` (`:1374-1383`): existing `basics/invalid-style-binding` (`<div …>{title}</div>`) ✅ read;
   - nested, no ref, dynamic text → simple `adoptText` (`:1374-1383`): `basics/invalid-style-binding-nested-text` = `<div><p style="color: {title ^= 'x'}">{title}</p></div>` (probe D shape);
   - generic attribute branch (rule a, `:324-332`): `basics/invalid-attribute-binding` = `<div><a href="{title ^= 'x'}">static</a></div>` → hydrate validations `toEqual` element validations (exactly 1);
   - non-interactive conditional with an empty adoption: `<div if="title"><p style="color: {title ^= 'x'}">static</p></div>` under a slow/fast-only condition → exactly 1;
   - forEach item root, non-text and text: `basics/invalid-style-binding-foreach` with two lists — `<li … style="color: {name ^= 'x'}"><b>x</b></li>` and `<li … style="color: {name ^= 'x'}">{name}</li>` (`:480`) — exactly 2 validations (one per list, no duplicates);
   - no-duplicate guard: forEach item with a nested `<b style="color: {name ^= 'x'}">x</b>` → exactly 1 (fails with 2 if the create-body rule is skipped).
     One extra `class` assertion (probe D page, existing `basics/invalid-class-binding`): hydrate validations `toEqual` element validations — covers rule (a) for other attribute kinds.
4. All existing style fixtures (static `cssText`, dynamic style objects) unchanged — full `yarn test` in `compiler-jay-html` green except pre-existing unrelated failures.
5. `jay-stack validate` on a scratch project containing the fixture page reports the style error. Record the exact output in Implementation Results, including whether the message appears twice (once from the element compile, once from SSR). Doubling is expected and out of scope — deduping is a separate effort.
6. `yarn confirm` at repo root before PR.

## Scope Pre-mortem

- _"It grew into retyping the parser."_ — Guarded: Q&A rejects it.
- _"Hydrate was forgotten and drifts."_ — Fixed structurally (TL;DR 3), one test per branch.
- _"Hydrate patching sprawls into per-site edits."_ — Guarded by the named shared cause and three rules; no new types; element target unchanged in shape.
- _"Validations double-reported inside forEach/if."_ — Guarded by the create-body single-source rule and the no-duplicate test.
- _"Hydrate test went false-green via the adopt path."_ — Guarded by the static, nested-text and forEach tests.
- _"A return path misses attribute validations again."_ — Guarded structurally: one wrapper exit, not a per-path list.
- _"Duplicate messages in `jay-stack validate` blamed on this."_ — Expected and owned by the dedupe concept; noted, not fixed here.
- _"A valid style starts failing."_ — Only taken when `validationsOf` returns non-empty, which only happens on the fallback fragment; valid parses return a plain object ✅ (`validationsOf` checks `instanceof RenderFragment`).

## Implementation Plan

**Phase 1 — element target** 0. Resolve ⚠️ claims for this phase (none open; re-check `validationsOf` and the `renderStyleAttribute` cites still match).

1. **Red:** flip `it.fails` → `it` in `generate-server-element.test.ts`; write the hand-written `generated-element.ts` fixture; add the element test (bug doc comment: expected 1 validation, actual 0). Run them — they fail.
2. **Green:** edit `renderStyleAttribute`.

**Phase 2 — hydrate target** 0. Resolve ⚠️ claims, each by running code (scratch probe, not committed):

- `renderDynamicAttributes` join (`:334-339`) emits no stray `, ` for empty-rendered fragments;
- `RenderFragment.merge('' + validations, body)` keeps body's rendered/imports/refs/parentDepth (rule c wrapper);
- every hydrate-only validation source is also reported by the create body, so dropping `itemContent`/`childContent` loses nothing: forEach `childValidations` (`:410-450`), headless-instance / component props inside a forEach item and an `if`, and probe cases H/I/J. Any source the create body does not report stays merged at that site (record it in Implementation Results).

1. **Red:** add the fixtures/tests from Verification 3. Run — all fail with 0 validations.
2. **Green, in this order:** (a) → (b) → run the suite: the no-duplicate guard and forEach tests must now be **red with 2** (proves the guard can fail) → (c) wrapper → create-body single-source edit at `:563-567` and `:269-273` + non-interactive conditional empty-adoption return → all green; `grep -n "attributes.validations"` inside `renderHydrateElementBody` returns nothing.

**Phase 3 — wrap-up**

1. Run the `compiler-jay-html` suite; run Verification 5 (`jay-stack validate`); then `yarn confirm`.
2. CHANGELOG under `## Unreleased`:
   `- **Fix (DL#298):** an invalid \`style\` binding (\`style="color: {title ^= 'x'}"\`) is now a validation in the element and hydrate targets too, with the same message as the server target. Before, the client compile passed silently and only SSR failed.`
3. Update this log's status to `[Implemented]` + index line, append Implementation Results.

## Examples

```html
<div style="color: {title ^= 'x'}">{title}</div>
```

| Target  | Before                               | After                          |
| ------- | ------------------------------------ | ------------------------------ |
| element | 0 validations, `style: {cssText: …}` | 1 validation, no style emitted |
| hydrate | 0 validations                        | 1 validation                   |
| server  | 1 validation, empty output           | unchanged                      |

## Trade-offs

- Keeps the `parseStyleDeclarations` type lie (cheap, local) instead of fixing the type (clean, wider). The lie is already documented at `validationsOf`.
- Client compile now fails for these files — intended; it was always an invalid template.

## jay-feedback decision

**Validation:** yes — this restores an existing deterministic check to the element/hydrate targets, so `jay-stack validate` and client builds catch it. **Agent-kit:** neither — no new pattern for agents to learn; the error message already shows valid style syntax (`expression-compiler.ts:387-392`).

## Implementation Results

Implemented 2026-12-28, phase by phase, tests red before code.

**Phase 1 (element).** `renderStyleAttribute` returns `new RenderFragment('', Imports.none(), validations)` when `validationsOf(parsed)` is non-empty. Red: the flipped `it` in `generate-server-element.test.ts` and the new element test both failed (0 validations), then passed. `basics/invalid-style-binding/generated-element.ts` was written by hand (the div has `{}` attributes, no `style`).

**Phase 2 step 0 (claims).**

- ✅ `RenderFragment.merge` with an empty-rendered left side keeps the right side's `rendered`, imports, refs, recursive regions and `parentDepth` (`render-fragment.ts:293-313`, read). All hydrate output fixtures still match, which confirms it.
- ✅ The `renderDynamicAttributes` join uses `RenderFragment.merge`, so an empty-rendered fragment adds no stray `, ` (all hydrate fixtures unchanged).
- ✅ Create bodies vs. the adopt walk: a scratch probe compiled every fixture folder (137) with the element and hydrate targets before and after. Hydrate validations changed only in: `basics/invalid-class-binding` 0→1 and `basics/invalid-style-binding` 0→1 (intended), `contracts/page-with-keyed-headless-element` 0→1 and `contracts/page-with-region-missing-parent` 0→1 (real errors that `mergeHydrateFragments` used to drop), `recursive-html/two-with-data` 1→0 (a hydrate-only `the data field [value] not found` that the element target does not report either, now covered by the create body only), and `recursive-html/indirect-recursion-2` 0→1 (`forEach directive - resolved forEach type is not an array [forEach=.]`, see below).
- Finding 4: `data-jay-dynamic` text (`hydrate.ts`, `renderHydrateElementBody`) still drops the validations of a `parseTextExpression` result without the `dynamicText` import. The attribute is a slow-render artifact that the element target never reads, so there is no element-side report to keep parity with; left as is. `parseServerCondition` validations are threaded in the non-interactive conditional (`renderedCondition.validations`) ✅.

**Phase 2 (hydrate).** Rules (a), (b), (c) and the create-body single source, as designed. `grep attributes.validations` inside `renderHydrateElementBody` returns 0 hits.

### Deviations

1. Reused the existing `basics/invalid-attribute-binding` and `basics/invalid-class-binding` fixtures instead of new same-named ones. Also reused `invalid-property-binding`, `invalid-boolean-attribute-binding` and `invalid-boolean-property-binding` for cheap "hydrate validations equal element validations" checks. Those three plus `invalid-attribute-binding` already passed before the fix (their fallback fragments carry a dynamic import), so they are guards, not red tests.
2. **Non-interactive conditional — claim reworded.** The design said an empty `adoption` returns nothing and must return the validations. Inaccurate: the call passes `forceAdopt=true`, so `adoption` is only empty on an html-content error return, and then the code falls through to the plain-element path (`renderHydrateElementContent(element, …, null)` at the end of `renderHydrateElement`), which reports the child's validations again. Only the condition's own validations could be lost there. No code change at that site. The test is named "a non-interactive conditional child (guarded adoption)" and uses a `page.jay-contract` (fixture `basics/invalid-style-binding-non-interactive-condition`), like `hydrate-invalid-non-interactive-condition`.
3. Added hydrate tests for `adoptDynamicElement` (parent with an interactive forEach child and an invalid own style, `basics/invalid-style-binding-dynamic-children`) and an interactive conditional root with an invalid own style (`basics/invalid-style-binding-interactive-condition`). The `adoptDynamicElement` child-loop push of empty-rendered children's validations is a structural guard: no fixture reaches it with a validation that another rule does not also cover.
4. **File-level dedupe found (claim falsified, see below).** `generateElementHydrateFile` returns `[...new Set(renderedHydrate.validations)]` (DL#241, `jay-html-compiler.ts`, end of the function). So duplicates never show at file level, and the planned "forEach exactly 2" with two identical messages could not pass. The forEach fixture's two lists use distinct expressions (`{name ^= 'x'}`, `{name ^= 'y'}`). The no-duplicate guards call the exported `renderHydrate` directly (test helper `hydrateWalkerValidations`) and were observed red with 3/2/2 after rules (a)–(c) and before the single-source edit, then green.
5. The `hasDynamicAttrs` branch of the body also dropped `children.validations` when the children rendered nothing; it now takes them regardless (same shared cause, not in the design's list).
6. Rule (a) uses a small helper `hasValidationsOrImport(fragment, import)` for five branches instead of repeating `validations.length > 0 ||` inline; style keeps its two-import check inline.
7. **Behaviour change to flag:** `recursive-html/indirect-recursion-2` (`with-data` + `forEach="."`) now fails the hydrate compile with a forEach-type validation that the element target does not report. The hydrate walker already reported such errors for 11 other `recursive-html` fixtures before this change (baseline probe); this one was hidden by the `mergeHydrateFragments` filter. Hydrate support for `with-data` recursion is a pre-existing gap, out of scope here; no test covers hydrate for recursive-html.

### Test results

- `compiler-jay-html`: 977/977 passing (4 skipped), including 1 new element test, 1 flipped server/element test, and 16 new hydrate tests (7 branch cases, forEach roots, 3 no-duplicate guards, 5 element-parity checks).
- `yarn confirm` at the repo root: passed (exit 0), 2026-12-28.
- Verification 5 (`jay-stack validate` on a scratch project): done in QA, see "QA results" below.

### Claims falsified

- "forEach item roots, two lists → exactly 2 validations" and "no-duplicate guard fails with 2" at the `generateElementHydrateFile` level: false, because of the DL#241 file-level `Set` dedupe. Verified at the `renderHydrate` level instead.
- "Non-interactive conditional with an empty adoption returns nothing": false (falls through to the plain-element path; see deviation 2).
- Plan step "after (a) → (b) the no-duplicate guards are red with 2": they went red only after rule (c), because a static nested element's own attribute validations reach the walk only through the wrapper.

### Review round fixes (2026-12-28)

- **Deviation 7 resolved (review blocker).** The hydrate walker had no `<with-data>` handling, so it resolved the subtree against the page's root type. The new `renderHydrateWithDataValidations` takes the subtree's validations from the element target (`renderNode` on the `<with-data>` element, which resolves the accessor scope and `<recurse>`), and emits no adoption for it. The subtree stays server-rendered HTML. This matches what the hydrated page did on `main`, where the forEach was silently dropped. Walking the subtree in the with-data scope was tried and rejected: it emits `hydrateForEach(vs1 => vs1, …)` against the root view state, because the hydrate runtime has no `withData` scope. Hydrating `with-data` subtrees remains a pre-existing gap, out of scope.
- Red→green tests: `with-data scope (DL#298)`, where `indirect-recursion-2` has 0 hydrate validations (red: "resolved forEach type is not an array [forEach=.]"), plus a fixture-wide parity test: every fixture page that is clean on the element target is clean on hydrate, except 8 `<recurse>` pages that a hydrated page does not support (they failed on `main` too). A survey against `origin/main` showed that no fixture clean on hydrate there now fails, other than the invalid-binding fixtures and the two real errors below. `nested-btree` and `two-with-data` lost spurious root-scope errors.
- CHANGELOG notes the behaviour change: hydrate now reports real errors it used to hide (`contracts/page-with-keyed-headless-element`, `contracts/page-with-region-missing-parent`).
- Tests: `compiler-jay-html` 1124/1124 passing (4 skipped).

### Review round 2 fixes (2026-12-28)

> ⚠️ **Correction** (to "Review round fixes", Deviation 7 resolved): "emits no adoption for it … This matches what the hydrated page did on `main`" is wrong. On `main` the hydrate walk did adopt inside `<with-data>`: `recursive-html/indirect-recursion-2` registered `ReferencesManager.for(options, ['menuItem'], …)` and emitted `adoptElement('S0/0', {}, [adoptDynamicElement('S0/0/0/0', {}, [], refMenuItem())])`. Returning only the element target's validations dropped that adoption while the refs type still declared `menuItem`, a runtime break.

- **Fix.** `renderHydrateWithData` runs the normal hydrate walk for the `<with-data>` subtree (as on `main`) and keeps its rendered code, imports and refs; only the validations are replaced by the element target's validations for the subtree (accessor scope, `<recurse>`).
- ✅ Generated hydrate code for all 4 `<with-data>` fixtures (`indirect-recursion-2`, `nested-btree`, `two-with-data`, `with-data-at-root`) is byte-identical to merge-base `72d7845a3`. Only the validations differ: `nested-btree` and `two-with-data` no longer report the false page-scope errors (on `main` these were build failures from those false errors, not from the code).
- Red→green test: `keeps adopting refs inside the with-data subtree` compares the full hydrate output of `indirect-recursion-2` with the new fixture `generated-element-hydrate.ts` (red on the round-1 code: empty refs and `adoptElement('S0/0', {}, [])`).
- Parity test: excluded fixtures are reported as skipped (explicit `needsProject` list for `plugin-styles/src/components/child`, the only page that throws standalone: plugin `brand-ds` not found; element-invalid pages skip via `context.skip()`), no more `.catch(() => undefined)`.
- Tests: `compiler-jay-html` 1091 passed, 38 skipped (skips are the parity exclusions).

### QA results (2026-12-28)

Live check on a copy of the `smoke-test` example, using the branch's built `jay-stack` CLI and dev server:

- **Invalid style binding** (`<div style="color: {title ^= 'x'}">{title}</div>`): `jay-stack validate` exits 1 with the parse error reported twice, once from the element compile and once with the `[SSR]` prefix. Merging the two is a separate effort. The dev server shows the same error in the browser error overlay. ✅
- **Valid style binding** (`style="color: {color}"`): validate passes, and the page renders with computed colour `rgb(255, 0, 0)`. ✅
- **Valid `with-data` recursive menu** (the `indirect-recursion-2` shape): validate reports no element, hydrate or SSR error for it. The page renders an empty list with this test's inline data. Its hydrate code is byte-identical to the code before this change, so the empty list does not come from this change. ⚠️ Rendering not verified.
