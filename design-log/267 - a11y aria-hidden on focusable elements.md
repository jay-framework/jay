# Design Log #267 — a11y: `aria-hidden` on focusable elements

**Status:** [Design]
**Owner package:** `packages/plugins/a11y-validator`

## Decisions for the Implementer (TL;DR)

1. **One new rule, `aria-hidden-focusable`**: `error`, WCAG 4.1.2, `attribute: 'aria-hidden'`. Equivalent of axe `aria-hidden-focus` and W3C ACT rule 6cfa84.
2. **Fires** on a keyboard-reachable element when it or any ancestor has a static `aria-hidden` whose value, trimmed and lower-cased, is `true`. **One finding per reachable element**; the message names the **outermost** `aria-hidden="true"` element. A nested `aria-hidden="false"` does not undo an outer `true` (ACT).
3. **Keyboard-reachable = the existing `isKeyboardReachable`** (`swipe-rules.ts:214`), moved to `lib/dom.ts` and shared by both rules. No new predicate. It covers `a`/`area[href]`, `button`, `input` (not `type="hidden"`), `select`, `textarea`, `summary` (first child of `<details>` only), `contenteditable` (not `false`), `audio`/`video[controls]`, `iframe`, and any element with `tabindex >= 0`.
4. **Three fixes while moving it** (each changes what it returns; listed in Implementation Plan step 2):
   - `aria-hidden="true"` no longer makes an element unreachable: `aria-hidden` does not remove anything from the Tab order (ACT, axe). The swipe rule keeps that check locally, so its behaviour does not change.
   - A statically disabled control is unreachable even with `tabindex="0"` (HTML: a disabled control is not focusable). Today `tabindex` is checked first.
   - `hidden` follows Jay condition syntax (TL;DR 5): only `hidden`, `hidden=""`, `hidden="hidden"` are static.
5. **Jay boolean attributes are conditions.** In jay-html `disabled="isSubmitting"` and `hidden="!isVisible"` are conditions without braces (`jay-html-template-syntax.md:106-125`, compiler `jay-html-compiler-shared.ts:121-128`). **Static** = valueless, empty, or the attribute's own name (`disabled="disabled"`), the convention `isStaticallyDisabled` (`swipe-rules.ts:238-242`) already uses and tests (`swipe-gestures.test.ts:300-310`). Any other value, braced or not, is a condition.
6. **Trigger vs. exemption.** A bound **trigger** (`aria-hidden="{x}"`) means we cannot know the element is hidden: no finding. A conditional **exemption** (`hidden="!open"`, `disabled="isLoading"`, `tabindex="{t}"`) under a static `aria-hidden="true"` means the region is always hidden from screen readers but only sometimes out of the Tab order. In the shown or enabled state the bug is certain, so the rule **fires**.
7. **Exemptions (no finding):** static negative `tabindex`; static `disabled` on `button`/`input`/`select`/`textarea`; such a control inside a `<fieldset>` with static `disabled`, unless it is inside that fieldset's first `<legend>` child; `inert` on the element or an ancestor, **with any value** (TL;DR 8); static `hidden` on the element or an ancestor.
8. **Any `inert` counts.** `inert` is not in the compiler's boolean attribute list (`jay-html-compiler-shared.ts:118-128`), so `inert="{x}"` is most likely always present in the DOM (⚠️ assumed, runtime not checked). Firing there could be a false error, so any `inert` exempts. The missing boolean entry is a separate framework issue.
9. **Component tags are transparent**: `aria-hidden` and `tabindex` on `<jay:x>`/`<my-widget>` are props. The walk ignores them as hiding roots and never reports the tag, but continues into its children.
10. **Suppression**: `a11y: { allow-aria-hidden-focusable: true }` via the existing `isSuppressed(ctx, 'allow-aria-hidden-focusable')` (`a11y-validator.ts:19`). Same key shape as DL#244 (`allow-<rule-id>`).
11. **One O(n) pass** `checkAriaHiddenFocusable(ctx.body, findings)` in `a11y-validator.ts`, called right after `checkNestedInteractive` (`:323`). It carries `{ hiddenRoot, exempt, controlsDisabled }` downward, like `checkNestedInteractive` carries its ancestor.

## Background

`a11y-validator` ships structural WCAG rules (DL#147 catalog, DL#166 forms, DL#167 nested interactive, DL#244 focus/inert/dialogs, DL#245 form hints). `aria-hidden="true"` removes a subtree from the accessibility tree but **not** from the Tab order. A keyboard user lands on a control that a screen reader cannot announce: silence, or the name of whatever was focused before.

## Problem

Typical AI- and hand-written patterns:

- Carousel clones or "off-screen" slides wrapped in `aria-hidden="true"` that still contain links and buttons.
- `aria-hidden="true"` put on an icon **button** instead of the icon inside it.
- A "visually closed" drawer/menu hidden with `aria-hidden` but not `inert`.

All are statically visible in the jay-html body. None of the current rules catches them.

## Prior Art / Adjacent Mechanisms

| Mechanism                                         | Where                                                                                    | Solves / constrains                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `isKeyboardReachable(el)` (swipe gestures)        | `swipe-rules.ts:214-235` ✅ verified                                                     | Answers **exactly** our question: is the element in the Tab order. Already treats a bound `tabindex` as reachable (`:217`), checks `summary` as first child of `<details>` (`:228-229`). **Reused**, moved to `lib/dom.ts`, with the three fixes in TL;DR 4.                                                                   |
| `isOutOfTabOrder(el)`                             | `swipe-rules.ts:249-254` ✅ verified                                                     | Counts `aria-hidden="true"` as out of the Tab order (`:253`): wrong per ACT and axe, but meaningful for swipe ("not a usable prev/next control"). Stays in `swipe-rules.ts` for that meaning; the shared predicate drops the `aria-hidden` line.                                                                               |
| `isStaticallyDisabled(el)`                        | `swipe-rules.ts:238-242` ✅ verified                                                     | Encodes the Jay condition convention for boolean attributes (TL;DR 5). **Reused**, moved to `lib/dom.ts`; a sibling `isStaticallyHidden` uses the same convention.                                                                                                                                                             |
| Jay boolean attributes                            | `jay-html-compiler-shared.ts:118-128`, `jay-html-template-syntax.md:106-125` ✅ verified | `disabled`, `hidden`, `open`, `checked`… take condition syntax. `inert` is **not** in the list. Constrains what "static" means.                                                                                                                                                                                                |
| `isFocusable(el)` (DL#167)                        | `a11y-validator.ts:550-564` ✅ verified                                                  | Answers "is this **interactive content** for nesting?" Counts widget roles without `tabindex` (`:551-552`) and ignores `disabled`. A different question. **Not reused.**                                                                                                                                                       |
| `isFocusableByDefault(el)` (DL#244)               | `focus-rules.ts:151-156` ✅ verified                                                     | Answers "can this show a **focus ring**?" Counts any `tabindex`, including `-1`. A different question. **Not reused.**                                                                                                                                                                                                         |
| `dom.ts` helpers                                  | `lib/dom.ts:3-54` ✅ verified                                                            | `tagOf`, `hasAttribute` (case-insensitive), `staticAttribute`, `isDynamicAttribute`, `allElements`, `isComponentTag`. **Reused**; shared predicates move here.                                                                                                                                                                 |
| `isSuppressed(ctx, key)`                          | `a11y-validator.ts:19-21` ✅ verified                                                    | Reads `ctx.validationOverrides.a11y[key]` (`plugin-validators.ts:44`). **Reused.**                                                                                                                                                                                                                                             |
| `aria-hidden` check in `getVisibleText`           | `a11y-validator.ts:627`, `:636`, `:663-664` ✅ verified                                  | Strict `=== 'true'`. Ours trims and lower-cases. Aligning it is out of scope.                                                                                                                                                                                                                                                  |
| W3C ACT rule 6cfa84; axe `aria-hidden-focus` 4.10 | w3.org ACT rules, dequeuniversity.com ✅ verified (pages read)                           | Pass: `tabindex="-1"`, `disabled`, `display:none`. Fail: `aria-disabled="true"` only, nested `aria-hidden="false"`, `details` + `summary`, off-screen link, `p tabindex="0"`. Inapplicable: valueless, `"false"`, `"yes"`. Exception: a focus sentinel that moves focus on receipt. WCAG 4.1.2. Neither page mentions `inert`. |

**Shared cause (CLAUDE.md rule 5).** The package has four "focusable?" predicates. Two answer this rule's question (`isKeyboardReachable` and the one the first draft wanted to add), so this DL reuses instead of adding. The other two answer different questions (nesting, focus ring) and stay. Merging them is the DL#167 follow-up.

**Null hypothesis.** Could an existing rule cover this? `checkNestedInteractive` only looks at interactive ancestors; DL#244 rules look at dialogs and outlines; swipe looks at carousels. No. Could a guide alone do it? The pattern is fully static and cheap to detect, and an error stops it before it ships, so validation first (CLAUDE.md "prevention" order).

## Questions and Answers

**Q1: Severity?** A: `error` (user decision). It is a WCAG A failure with no legitimate use; suppression exists for edge cases.

**Q2: Which value of `aria-hidden` counts?** A: The static value, `trim().toLowerCase() === 'true'`. `"false"`, `""`, valueless, any other token and bound `{x}` do not count. This is broader than ACT, which matches `"true"` and notes that some browsers are case-sensitive (Q11).

**Q3: Nested `aria-hidden` — how many findings?** A: One per reachable element, naming the outermost `aria-hidden="true"` element. Two reachable elements under one wrapper give two findings (two fix sites).

**Q4: Is an element with `aria-hidden="true"` and `tabindex="0"` itself a violation?** A: Yes (self counts as "ancestor-or-self").

**Q5: Does an inert ancestor apply even above the `aria-hidden` element?** A: Yes. `inert` on any ancestor-or-self removes the element from the Tab order.

**Q6: Invalid `tabindex` (`"abc"`) on a `<button>`?** A: Ignored, as in browsers: the button stays reachable and fires. On a `<div>` it is not reachable.

**Q7: `hidden` attribute on an ancestor.** An element under `hidden` is not rendered, so not focusable; axe skips it. Proposal: treat static `hidden` like `inert` (no finding).

A (reviewer approved): Static `hidden` on the element or an ancestor → no finding. Erring here is a missed finding, never a false error. "Static" follows TL;DR 5. `hidden="!open"`, `hidden="{x}"` and `hidden="until-found"` are conditions in jay-html, so they do not exempt: `<div aria-hidden="true" hidden="!open"><button>` is the exact bug once opened.

**Q8: `<fieldset disabled>`.** It disables all form controls inside, except those in its first `<legend>`. First proposal was to defer.

A (reviewer approved): **Do it in this PR.** Deferring would produce a false **error** on controls in a disabled fieldset, against the principle used for `hidden`. Rules from the HTML spec (verified): a static `disabled` on `<fieldset>` disables descendant `button`/`input`/`select`/`textarea`, except descendants of the fieldset's first `<legend>` element child. Links and `tabindex` elements are not disabled by it. A conditional `disabled="x"` on the fieldset does not exempt (TL;DR 6).

**Q9: Why not trust `staticAttribute` for `disabled`/`hidden`?** A: It treats only values with `{` as bound (`dom.ts:29-33`). In jay-html `disabled="isSubmitting"` is a condition too, so `staticAttribute` would call it "always disabled" and miss the bug. Boolean attributes use `isStaticallyDisabled` / `isStaticallyHidden`.

**Q10: Focus sentinels (`<div tabindex="0" aria-hidden="true">` that move focus on receipt)?** A: ACT passes them; statically we cannot see the focus handler, so the rule fires. Accepted: they belong to hand-rolled focus traps, and DL#244 already steers authors to `<dialog>`. Authors who keep one suppress the rule.

**Q11: Where does the rule knowingly differ from ACT?** A: Two places, both deliberate:

- **Conditional exemptions fire.** ACT judges the current state; a template describes every state, so the rule fires when **some** rendered state fails ACT.
- **`" TRUE "` counts as hidden** (user spec). In browsers that match case-insensitively it is the bug; in the others the author still has to write `true`.

## Design

```mermaid
flowchart TD
    A["walk(el, hiddenRoot, exempt, controlsDisabled)"] --> B["component tag? keep state, skip checks"]
    A --> C["hiddenRoot' = hiddenRoot ?? (static aria-hidden=true ? el : undefined)<br/>exempt' = exempt or has inert (any value) or isStaticallyHidden(el)<br/>controlsDisabled' = (controlsDisabled or el is fieldset with static disabled)<br/>and not (el is the first legend child of such a fieldset)"]
    C --> D{"hiddenRoot' and not exempt'<br/>and isKeyboardReachable(el)<br/>and not (controlsDisabled' and isFormControl(el))?"}
    D -- yes --> E["push error, WCAG 4.1.2<br/>names hiddenRoot'"]
    D -- no --> F
    E --> F["walk children with (hiddenRoot', exempt', controlsDisabled')"]
```

The first-legend exemption applies to the legend's subtree only: when walking a fieldset with static `disabled`, its first `<legend>` element child is walked with `controlsDisabled` as it was **outside** that fieldset.

Shared helpers in `lib/dom.ts` (moved from `swipe-rules.ts`, then fixed):

```typescript
/** Static per Jay boolean-attribute syntax: valueless, "" or "disabled". Any other value is a condition. */
export function isStaticallyDisabled(el: any): boolean;
/** Same convention for `hidden`: valueless, "" or "hidden". */
export function isStaticallyHidden(el: any): boolean;
/** button, input (not type=hidden), select, textarea. */
export function isFormControl(el: any): boolean;
/** In the sequential (Tab) focus order, judged on the element alone. Conditions read as the reachable state. */
export function isKeyboardReachable(el: any): boolean;
```

`isKeyboardReachable`, in order:

1. `isStaticallyHidden(el)` → `false`.
2. `isFormControl(el)` and `isStaticallyDisabled(el)` → `false` (disabled wins over `tabindex`).
3. `tabindex` bound → `true`; static and matches `/^\s*-\d+\s*$/` → `false`; static and matches `/^\s*\d+\s*$/` → `true`; otherwise ignore it.
4. Element defaults as today (`swipe-rules.ts:221-234`): `a`/`area` with `href`, form controls, first `summary` of `details`, `contenteditable` not `false`, `audio`/`video[controls]`, `iframe`.

`swipe-rules.ts` keeps `isOutOfTabOrder` as `isStaticallyHidden || static negative tabindex || aria-hidden="true"` (built from the shared helpers) and calls the shared `isKeyboardReachable` after it, so swipe still treats `aria-hidden` controls as unusable.

Finding shape:

```typescript
{
    severity: 'error',
    message: 'Focusable <button> is inside aria-hidden="true" <div> (WCAG 4.1.2)',
    // self case: 'Focusable <button> has aria-hidden="true" (WCAG 4.1.2)'
    suggestion:
        'aria-hidden hides the element from screen readers but not from the keyboard. ' +
        'Remove aria-hidden, move it to the decorative child, or use inert to hide the whole region. ' +
        'Suppress with a11y: { allow-aria-hidden-focusable: true }.' /* + A11Y_GUIDE via pushFinding */,
    element: '<button>',
    attribute: 'aria-hidden',
}
```

## Scope pre-mortem

| Not handled                                                                                     | Decision                                                                              |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `display:none`, `visibility:hidden` from CSS                                                    | Out of static reach without a CSS engine (missed findings, not false errors)          |
| CSS overriding `hidden` (`[hidden]` + `.panel { display: flex }`)                               | Known limit: visible but treated as exempt (missed finding). Guide mentions it        |
| Focus sentinels                                                                                 | Q10: fires; suppression                                                               |
| `aria-hidden` set at runtime from TS (`refs.x.exec$`)                                           | Out of static reach; runtime a11y epic                                                |
| `inert` missing from the compiler's boolean attributes, so `inert="{x}"` probably never toggles | Separate framework DL; here any `inert` exempts                                       |
| `swipe-gestures.md:63` says an `aria-hidden="true"` element "is not a keyboard path"            | Wording fix in a separate change; the swipe rule's behaviour is right for its purpose |
| `getVisibleText` strict `=== 'true'`                                                            | Separate small fix                                                                    |
| Merging `isFocusable` / `isFocusableByDefault` with `isKeyboardReachable`                       | DL#167 follow-up                                                                      |
| Form-associated custom elements disabled by `<fieldset>`                                        | Treated as component tags (transparent); not checked                                  |

## Implementation Plan

1. **Red tests** in `test/validators/a11y-validator.test.ts`, new `describe('aria-hidden on focusable elements')`, table-driven, full `toEqual` on findings (no `toContain`):
   - **fires:** `a[href]`, `area[href]`, `button`, `input` (text), `select`, `textarea`, first `summary` in `details`, `div[tabindex="0"]`, `contenteditable`, `video[controls]`, `iframe`; self case (`<button aria-hidden="true">`); value `" TRUE "`; bound `href="{url}"`; `aria-disabled="true"` only; nested `aria-hidden="false"` inside `aria-hidden="true"`; conditional exemptions under static `aria-hidden="true"`: `hidden="!open"`, `hidden="{x}"`, `hidden="until-found"`, `disabled="isLoading"`, `tabindex="{t}"`; `<button tabindex="0" disabled="isLoading">`; a link inside `<fieldset disabled>`; a control in the fieldset's first `<legend>`; a control in a `<fieldset disabled="isLocked">`;
   - **one finding** naming the outer element for nested `aria-hidden="true"`; two reachable elements under one wrapper → two findings;
   - **no finding:** `tabindex="-1"`; `disabled` (valueless, `""`, `"disabled"`) on each of the 4 controls; `<button disabled tabindex="0">`; a control inside `<fieldset disabled>`; inside `inert` and `inert="{x}"`; `inert` above the `aria-hidden` element; inside static `hidden`; `hidden` on the element itself; `<a>` without `href`; `summary` that is not the first child of `details`; `role="button"` without `tabindex`; `aria-hidden="false"`; `aria-hidden="{x}"`; valueless `aria-hidden`; `<input type="hidden">`; `aria-hidden` on a component tag; decorative `<span aria-hidden>` inside a button;
   - **suppression:** `validationOverrides: { a11y: { 'allow-aria-hidden-focusable': true } }` → none.
2. **Move and fix the shared helpers** (`lib/dom.ts`), then **swipe tests** in `test/validators/swipe-gestures.test.ts`: existing tests stay green, and new tests pin the two intended changes: a `<button disabled tabindex="0">` sibling is no longer a keyboard path; a `hidden="!isVisible"` prev/next button counts as a keyboard path (same rule as `disabled="atStart"`, `:300-310`).
3. **Rule:** `checkAriaHiddenFocusable` in `a11y-validator.ts`, called after `:323` when not suppressed.
4. **Docs:** `agent-kit/designer/a11y-patterns.md` new section "aria-hidden on Focusable Elements" (❌/✅, `inert` instead of `aria-hidden` for regions, the CSS-over-`hidden` limit); DL#147 a11y table row; `design-log/index.md` row under Plugin System with status tag.
5. **Scan** every `.jay-html` in the repo with the rule; `yarn confirm` (or package `test` + `build:check-types` + `format`).
6. **Append** Implementation Results.

## Examples

```html
<!-- ❌ carousel clone still in the Tab order -->
<div class="slide clone" aria-hidden="true">
  <a href="/p/1">Product</a>
</div>

<!-- ✅ inert removes it from both trees -->
<div class="slide clone" inert>
  <a href="/p/1">Product</a>
</div>

<!-- ❌ the button itself is hidden -->
<button aria-hidden="true" ref="close">✕</button>

<!-- ✅ hide only the glyph, name the button -->
<button aria-label="Close" ref="close"><span aria-hidden="true">✕</span></button>

<!-- ❌ drawer: aria-hidden is permanent, hidden is a condition, so the open drawer is silent -->
<nav aria-hidden="true" hidden="!isOpen"><a href="/a">A</a></nav>

<!-- ✅ one condition drives the whole state -->
<nav hidden="!isOpen"><a href="/a">A</a></nav>

<!-- ✅ disabled fieldset: the controls are not in the Tab order -->
<div aria-hidden="true">
  <fieldset disabled><input name="email" /></fieldset>
</div>
```

## Trade-offs

- **Error, not warning**: breaks `validate` on real violations. Mitigated by never firing on a bound `aria-hidden`, by the static exemptions (`inert`, `hidden`, `disabled`, disabled fieldset, negative `tabindex`) and by suppression. Conditional exemptions do fire (TL;DR 6): there the bug is certain in the shown state.
- **Shared predicate**: swipe behaviour changes in two cases (Implementation Plan step 2). Both follow HTML and the Jay condition syntax, and both are pinned by tests.
- **Stricter than ACT** in two documented places (Q11) and on focus sentinels (Q10).

## Verification Criteria

1. Every "fires" test from Implementation Plan step 1 is red before step 3 and green after; every "no finding" test is green before and after.
2. The nested case produces exactly one finding naming the outer element.
3. Suppression test returns no `aria-hidden-focusable` finding.
4. All existing a11y-validator and swipe tests stay green; the two new swipe tests pin the intended changes.
5. Repo scan: 0 findings. Pre-check ✅ verified: `aria-hidden` appears in 3 of 654 `.jay-html` files, all on non-focusable `<span>`s (`fake-shop/.../[slug]/page.jay-html:36-40`, `create-jay/templates/page.jay-html:165`, `create-jay/test/fixtures/home-page-with-ui-kit.jay-html:162`).
6. `yarn confirm` (or package test + type check + format) passes.

---

## Implementation Results

### What shipped

- `lib/dom.ts`: shared `elementChildren`, `isStaticallyDisabled`, `isStaticallyHidden`, `isFormControl`, `isKeyboardReachable` (moved from `swipe-rules.ts`, with the TL;DR 4 fixes).
- `lib/validators/a11y-validator.ts`: `checkAriaHiddenFocusable`, called after `checkNestedInteractive` unless `allow-aria-hidden-focusable` is set.
- `lib/validators/swipe-rules.ts`: local copies removed; `isKeyboardPath` = `!isOutOfTabOrder(el) && isKeyboardReachable(el)` keeps the swipe meaning of `aria-hidden`; `isOutOfTabOrder` uses `isStaticallyHidden`.
- Docs: `agent-kit/designer/a11y-patterns.md` section "aria-hidden on Focusable Elements"; DL#147 a11y row and note; `design-log/index.md` row.

### Tests

- Red phase: 35 failing before the rule existed (33 "fires" cases + 2 new swipe tests); every "does not fire" case green before and after, as planned.
- Green: **357/357** in `@jay-framework/a11y-validator` (286 before, 71 added: 69 in `a11y-validator.test.ts`, 2 in `swipe-gestures.test.ts`).
- `yarn confirm` at the repo root: exit 0 (package metadata, rebuild, `build:check-types` with 0 TS errors, all workspace tests: 938 passed, 1 expected fail, 4 skipped; format). The rebuild and format also rewrote 13 unrelated generated files (`.d.ts` and example `agent-kit` tables); they were reverted, as they are not part of this change.

### Repo scan

A scratch script ran `validate` on all **654** `.jay-html` files in the repository (body element or whole document) and kept findings with `attribute: 'aria-hidden'`: **0 findings**, 0 files failed to validate. A control input with a link inside `aria-hidden="true"` produced 1 finding, so the scan itself works.

### Deviations from the design

1. **`summary` = the first `summary` element child of `<details>`**, not the first element child as TL;DR 3 and the old swipe helper said. This is the HTML definition: `<details><p>…</p><summary>` still uses that summary. It also changes the swipe rule in that case (such a summary now counts as a keyboard path, as it should). Test: `summary after other content is still the summary`.
2. **An existing swipe test was updated.** `should not count a hidden, disabled or aria-hidden sibling button as a keyboard path` compares the full finding list; its `aria-hidden="true"` button is a true positive of this rule, so that case now expects the DL#267 error plus the swipe warning. The swipe behaviour itself is unchanged there.
3. **The walk starts at the root node itself**, not at its children, so `aria-hidden` on `<body>` (when the context body is the element) is honoured.
4. **Tests filter by `attribute: 'aria-hidden'`** and compare that list with `toEqual`. Other rules (labels, button names) fire on some fixtures and are not under test here.
5. **`elementChildren`** moved to `lib/dom.ts` with the other helpers (used by both rules).

---

## Follow-up: `getVisibleText` aria-hidden parsing

Closes the Scope pre-mortem row "`getVisibleText` strict `=== 'true'`" (deferred as a separate small fix; see also Prior Art, `aria-hidden` check in `getVisibleText`).

### Problem

Two checks in `a11y-validator.ts` answer the same question, "is this element `aria-hidden="true"`?", in different ways:

- `isAriaHiddenTrue` (`:583`, this DL) ✅ verified: `staticAttribute`, then `.trim().toLowerCase() === 'true'`.
- `collectVisibleText` (`:698`) and `getVisibleText` (`:707`) ✅ verified: `getAttribute('aria-hidden') === 'true'`.

So `aria-hidden="TRUE"` or `aria-hidden=" true "` is hidden for `aria-hidden-focusable`, but its text still counts for `adjacent-duplicate-text`, which then fires a false warning.

### Decision

`collectVisibleText` and `getVisibleText` call `isAriaHiddenTrue`. Nothing else changes.

- Bound values (`aria-hidden="{x}"`) behave as before: not hidden (`staticAttribute` returns `undefined`; the old strict check never matched `{x}` either).
- `getVisibleText` is used only by `checkDuplicateAdjacentText` (`:727-728`) ✅ verified, so only that rule is affected.
- `isOutOfTabOrder` in `swipe-rules.ts` is out of scope here (naming only; left for the DL#167 follow-up).

### Tests

In `test/validators/a11y-validator.test.ts`, `duplicate adjacent text` (inline HTML, as the rest of the package):

- `aria-hidden="TRUE"` on one of two identical siblings → no `identical text` finding (red before).
- `aria-hidden=" true "` on a descendant holding the only duplicate text → no finding (red before).
- `aria-hidden="false"` on one of two identical siblings → still flagged (green before and after).

### Results

- `lib/validators/a11y-validator.ts`: `collectVisibleText` (`:698`) and `getVisibleText` (`:707`) now call `isAriaHiddenTrue`.
- Red phase: the two new "passes" tests failed (2 failed / 445 passed); the `aria-hidden="false"` test was green.
- Green: **447/447** in `@jay-framework/a11y-validator` (444 before, 3 added). `tsc --noEmit` for the package: 0 errors. Prettier: clean.
- No deviations from the decision above.

### Review fixes (PR #255)

1. **A third strict check was missed.** `checkDuplicateAdjacentText` also had `current/next.getAttribute?.('aria-hidden') !== 'true'` (was `:734-735`; listed in Prior Art as `:663-664`). After the fix it was dead: `getVisibleText` already returns `''` for a hidden element, and `currentText && nextText` stops the finding. Deleted, not converted.
2. **One `aria-hidden` parser.** `isAriaHiddenTrue` moved to `lib/dom.ts` next to `staticAttribute`. `a11y-validator.ts` and `isOutOfTabOrder` in `swipe-rules.ts` (which had an identical inline copy) both import it. The shared cause of this follow-up was the copies of the check; with one helper, a fourth copy is the thing to avoid.

### Claims falsified

- This follow-up's Problem: "Two checks ... answer the same question". There were three call sites (see Review fix 1); the Prior Art row already cited all three.
- This follow-up's Decision: "Nothing else changes". The dead check and the swipe-rules copy also changed (Review fixes 1–2); behaviour is unchanged.

### Results (review fixes)

- `yarn build` at the repo root: 72 packages built. `@jay-framework/a11y-validator`: **447/447** passing (no new tests: behaviour unchanged). `tsc --noEmit` for the package: 0 errors.
- No deviations beyond Review fixes 1–2.
