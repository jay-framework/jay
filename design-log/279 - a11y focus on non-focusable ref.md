# Design Log #279 — a11y: `focus()` on a ref to a non-focusable element

**Status:** [Implemented]
**Owner package:** `packages/plugins/a11y-validator`

## Decisions for the Implementer (TL;DR)

Settled by the answers to Q1–Q6 (user approved).

1. **One new warning, `focus-non-focusable-ref`** (WCAG 2.4.3 Focus Order; `warning`, Q2). Fires when the component `.ts` calls `.focus()` inside `refs.<name>.exec$(…)` or `refs.<name>.find(…)?.exec$(…)` (Q5; `map(…)` is not handled) and the element with `ref="<name>"` in the jay-html cannot take focus: not natively focusable and no static `tabindex`.
2. **Typical fix it asks for:** `tabindex="-1"` on the target (a list heading after a row is deleted, a step heading). This is what `focus-and-dialogs.md:47` already recommends.
3. **Lives in the a11y-validator plugin**, not in stack-cli: the plugin already receives the parsed body and `filePath` (`plugin-validators.ts:39-45` ✅ verified). It finds the component `.ts` with the same lookup as stack-cli (`<name>.ts`, else `page.ts`; `component-source.ts:14-19` ✅ verified) and reads it at validation time (Q1). `ctx.filePath` is relative to the project; the jay-html path is `path.resolve(ctx.projectRoot, ctx.filePath)`, as stack-cli does itself (`validate.ts:2015` ✅ verified). Reading files from a validator is not new: `design-system-validator` does it (`run-design-analysis.ts` ✅ verified). The literal identifier `refs.` only (Q3).
4. **No TypeScript AST.** A scan of `maskSource` output (comments and string text blanked; `compiler-shared/lib/source-masking.ts:32` ✅ verified, already a plugin dependency `package.json:47` ✅ verified), with balanced-paren matching of the `exec$(…)` argument.
5. **One shared predicate `canTakeFocus(el)` in `lib/dom.ts`** ("programmatically focusable"), **replacing `isFocusableByDefault`** in the DL#244 outline rule (Q4): any static `tabindex` (including `-1`), `a`/`area[href]`, enabled form controls, `summary` of `details`, `contenteditable` ≠ `false`, `audio`/`video[controls]`, `iframe`.
6. **Silent cases (no finding):** bound `tabindex="{t}"`; `.tabIndex =` or `setAttribute('tabindex'` in the same `exec$` callback; ref on a component tag; ref whose **first segment** is a headless import key (`ctx.headlessImports[].key`); ref not found in the jay-html. Headless plugin code is out of scope (Q6).
7. **Suppression:** `a11y: { allow-focus-non-focusable-ref: true }` through `isSuppressed` (`a11y-validator.ts:30` ✅ verified), same key shape as DL#244/#267.

## Background

Moving focus from code is a standard pattern: after deleting a list row, focus the list heading; after rendering a new step, focus its heading. In Jay the code is `refs.heading.exec$((el) => el.focus())` (`component-refs.md:255-262`, `focus-and-dialogs.md:47-49` ✅ verified).

`HTMLElement.focus()` on an element that is not focusable (an `<h2>` or `<div>` without `tabindex`) does nothing. Focus stays where it was or, if the focused row was just removed, falls to `<body>`. A keyboard or screen-reader user loses their place.

## Problem

The bug is silent: no exception, no type error, no failing test. The guide documents `tabindex="-1"`, but nothing checks it. Two files are involved (`page.ts` and the jay-html), so neither the TS scans in stack-cli nor the jay-html rules in the plugin see it today.

## Prior Art / Adjacent Mechanisms

| Mechanism                            | Where                                                           | Solves / constrains                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `isKeyboardReachable(el)` (DL#267)   | `lib/dom.ts:101-118` ✅ verified                                | In the **Tab order**. Returns `false` for `tabindex="-1"` (`:108`), which is exactly the fix here. **Not reused as is.** Its element list (`:110-117`) is the base for `canTakeFocus`.                                                                                                                                                       |
| `isFocusableByDefault(el)` (DL#244)  | `focus-rules.ts:151-156` ✅ verified                            | "Can show a focus ring": any `tabindex`, `a[href]`, form elements. Close, but misses `summary`, `contenteditable`, `iframe`, media with controls, and ignores `disabled`. Candidate to merge with `canTakeFocus` (Q4).                                                                                                                       |
| `isFocusable(el)` (DL#167)           | `a11y-validator.ts`, DL#267 table ✅ (per DL#267)               | Interactive content for nesting; counts widget roles without `tabindex`. Different question. Not reused.                                                                                                                                                                                                                                     |
| `isDynamicAttribute(el, 'tabindex')` | `lib/dom.ts:105-106` usage ✅ verified                          | Bound `tabindex` cannot be judged: treated as focusable. Reused.                                                                                                                                                                                                                                                                             |
| stack-cli `.ts` line scans           | `validate.ts:749-795`, `:829-838`, `:2375-2381` ✅ verified     | Regex per line, once per component file, no jay-html at hand, no element predicates. Constrains placement: putting the rule here needs the jay-html and the predicates moved into stack-cli. Rejected for placement (Q1).                                                                                                                    |
| `maskSource`                         | `compiler-shared/lib/source-masking.ts:32` ✅ verified          | Blanks comments, strings, templates, regex. Already used by DL#248/#249 scans. Reused.                                                                                                                                                                                                                                                       |
| Ref name → `refs` key                | `jay-html-compiler-shared.ts:360-376` ✅ verified               | Page-own refs: key is `camelCase(originalName)` (`jay-html-compiler.ts:392-393` ✅ verified). Dotted refs (`ref="lineItems.removeButton"`) nest: `refs.lineItems.removeButton` (`jay-html-compiler.ts:373-376` ✅ verified). The rule compares the **whole dotted path**, each segment camelCased; a dot alone does not mean a headless ref. |
| `exec$` on collection refs           | `node-reference-types.ts:396-405` ✅ verified                   | `refs.items.find(…)?.exec$(…)` and `map((el) => el.exec$(…))`. The `find(…)?.exec$(` chain is matchable; `map` is not (Q5).                                                                                                                                                                                                                  |
| eslint-plugin-jsx-a11y, Biome        | `no-noninteractive-tabindex`, `interactive-supports-focus` docs | No rule for `.focus()` on a ref. `no-noninteractive-tabindex` explicitly allows `-1` for this purpose. No prior art to copy.                                                                                                                                                                                                                 |
| Guide                                | `focus-and-dialogs.md:45-49` ✅ verified                        | Already says "`tabindex="-1"` on the heading". The rule enforces existing guidance; the finding links to it.                                                                                                                                                                                                                                 |

**Null hypothesis.** The guide alone does not suffice: the failure is invisible at every other stage, and the pattern is static in the common case. Validation first (CLAUDE.md prevention order).

**Shared cause (CLAUDE.md rule 5).** This would be the fourth "focusable?" predicate. Q4 asks whether to merge it with `isFocusableByDefault` instead of adding one more.

## Questions and Answers

**Q1: Where does the rule live: a11y-validator plugin or stack-cli?**
Proposal: plugin. It has the body, `filePath`, and the element predicates; the stack-cli scan has neither the jay-html nor the predicates. Cost: the plugin reads a file for the first time (no `fs` in `lib/` today), and duplicates the 5-line `findComponentFile` (or it moves to `compiler-shared`).
A (user approved): **Plugin.** It reads the component `.ts` itself. `findComponentFile` moves to `compiler-shared` or is copied (implementer's choice; both are 5 lines).

**Q2: Severity?**
Proposal: `warning`. The scan is heuristic (regex, no types); an `error` on a heuristic is too strong.
A (user approved): **`warning`**, as in DL#244 and DL#271.

**Q3: Which `refs` identifier?**
Page components receive refs as a parameter whose name the author picks. Proposal: match the literal `refs.` only (the name in all guides and examples), and list other names as a known miss. Alternative: read the second parameter of the interactive function, which needs real parsing.
A (user approved): **Literal `refs.` only.** In the repo the interactive function's refs parameter is `refs` in 12 of 13 cases, `_refs` in one (✅ verified: grep of `.withInteractive(` signatures over `examples/` and `packages/`, 2026-12-17). Other names, destructuring and `refs[name]` are a documented miss.

**Q4: New `canTakeFocus` or merge with `isFocusableByDefault`?**
Proposal: one shared predicate in `lib/dom.ts`, used by both rules, if the DL#244 rule's results do not change in its tests. Otherwise a separate predicate.
A (user approved): **One shared predicate, replacing `isFocusableByDefault`.** A fourth predicate for the same question is the "second workaround" CLAUDE.md warns about. The outline rule's results may change (it gains `summary`, `contenteditable`, `iframe`, media with controls; a disabled control stops counting); that is the more correct answer. Check against the DL#244 tests; if a change there is unexpected, keep two predicates and record why in Implementation Results.

**Q5: Collection refs in `forEach`?**
Proposal: handle `refs.x.find(…)?.exec$(…)` (same element in the template, any item). Skip `map(…)` callbacks in v1.
A (user approved): **`find(…)?.exec$(…)` yes, `map(…)` no** in this DL.

**Q6: Headless plugin code** (`.focus()` in a plugin's component, element in the consumer's jay-html)?
Proposal: out of scope. The plugin's `.ts` is not next to the jay-html, and the contract's `elementType` says nothing about `tabindex`. The guide covers it.
A (user approved): **Out of scope.** A separate DL only if it shows up in practice.

## Design

```mermaid
flowchart TD
    A[jay-html ctx.filePath] --> B[find component .ts]
    B -->|none| Z[no findings]
    B --> C[maskSource]
    C --> D["find refs.NAME(.find(…)?).exec$("]
    D --> E[balanced-paren callback text]
    E --> F{"PARAM.focus( inside?"}
    F -->|no| Z
    F -->|yes| G{"tabIndex / setAttribute('tabindex' inside?"}
    G -->|yes| Z
    G -->|no| H["element with camelCase(ref) == NAME"]
    H -->|none, component tag, headless key| Z
    H --> I{canTakeFocus or bound tabindex?}
    I -->|yes| Z
    I -->|no| W[warning focus-non-focusable-ref]
```

**Callback parameter.** Taken from the first token after `exec$(`: `(el) =>`, `el =>`, `function (el)`. If none is found, any `.focus(` in the callback counts.

**Finding shape:**

```ts
{
    severity: 'warning',
    message: '<h2 ref="listHeading"> is not focusable, so refs.listHeading … .focus() in page.ts:42 does nothing.',
    suggestion: 'Add tabindex="-1" to the element. See agent-kit/designer/focus-and-dialogs.md',
    element: '<h2>',
    attribute: 'ref',
}
```

## Scope pre-mortem (what it will not handle)

| Gap                                                                     | Decision                     |
| ----------------------------------------------------------------------- | ---------------------------- |
| Element passed out of the callback (`exec$(focusFirst)`, helper)        | Known miss, documented       |
| `refs` under another name, destructured refs, `refs[name]`              | Known miss (Q3)              |
| `map(…)` on collection refs                                             | Deferred (Q5)                |
| Headless plugin components                                              | Out of scope (Q6)            |
| Focusability decided by an ancestor (`inert`, `hidden`, `display:none`) | Not checked: a different bug |
| `contenteditable`/`tabindex` added by CSS or other code paths           | Known miss                   |

## Implementation Plan

1. ~~Answer Q1–Q6.~~ Done.
2. `lib/dom.ts`: `canTakeFocus`, replacing `isFocusableByDefault` in `focus-rules.ts` (Q4), with fixture tests per element kind; DL#244 tests rerun.
3. `lib/validators/focus-call-rules.ts`: component file lookup, masked scan, callback extraction, ref matching.
4. Wire into `a11y-validator.ts` behind `isSuppressed(ctx, 'allow-focus-non-focusable-ref')`.
5. Fixtures in `test/fixtures/focus-non-focusable-ref/` (jay-html + `page.ts` pairs), full `toEqual` on findings.
6. Guide: one line in `focus-and-dialogs.md` naming the rule; DL#147 catalog entry.

## Examples

✅ No finding:

```html
<h2 ref="listHeading" tabindex="-1">Tasks</h2>
```

```ts
refs.listHeading.exec$((el) => el.focus());
```

✅ No finding (tabindex set in the same callback):

```ts
refs.listHeading.exec$((el) => {
  el.tabIndex = -1;
  el.focus();
});
```

❌ Warning:

```html
<h2 ref="listHeading">Tasks</h2>
```

```ts
refs.listHeading.exec$((el) => el.focus());
```

## Verification Criteria

- The ❌ example gives exactly one warning; each ✅ example gives none.
- Each silent case in TL;DR 6 has a fixture with no finding.
- Existing a11y-validator tests pass unchanged (or, under Q4, DL#244 results are unchanged).

## Trade-offs

- **Regex over AST:** cheap and consistent with DL#248/#249 scans; misses indirect flows. Acceptable for a warning.
- **Plugin placement:** the rule ships only with a11y-validator, and the plugin starts reading `.ts` files.
- **False positives** are expected to be rare (the tabindex-in-callback case is handled); misses are the larger share.

## Implementation Results

**Files**

- `lib/dom.ts`: `canTakeFocus` (exported) and `isNativelyFocusable` (shared tail of `isKeyboardReachable`, whose results do not change).
- `lib/validators/focus-call-rules.ts`: `checkFocusOnNonFocusableRef` (component file lookup, masked scan, callback, ref matching).
- `lib/validators/focus-rules.ts`: `isFocusableByDefault` removed; the inline-outline check uses `canTakeFocus`; the new rule runs from `checkFocusAndDialogs`.
- Tests: `test/validators/focus-call-rules.test.ts` with fixtures in `test/fixtures/focus-non-focusable-ref/` (`basic`, `element-kinds`, `headless-key`, `named-component`, `no-component-file`; each has `expected.json`, compared with `toEqual`); two DL#279 cases appended to `focus-and-dialogs.test.ts` for the outline change.
- Docs: `focus-and-dialogs.md` section `focus-non-focusable-ref`; DL#147 addendum.

**Test results**

- New tests written first and failing (6 failed / 157), then passing.
- `a11y-validator`: 455/455 passing (5 files); the 151 existing DL#244 tests pass unchanged.
- `tsc`: no errors. `yarn build` (vite, tsup, `validate-plugin`): success. The built `dist/tools.js` run on the `basic` fixture gives the 6 expected warnings.
- Live run: `yarn validate` in `examples/jay-stack/fake-shop`: a11y-validator "No issues found" (the example has no `.focus()` calls). The run exits 1 on an unrelated error: design-system-validator `design-md-refs` handler not exported.

**Deviations**

1. **Wiring (plan step 4).** The rule runs inside `checkFocusAndDialogs` and uses its `report` (suppression `allow-<rule>`, guide pointer), not a separate `isSuppressed` call in `a11y-validator.ts`. Same key, same behaviour, one mechanism for all focus rules. It also returns early when suppressed, so the `.ts` is not read.
2. **Invalid `tabindex`.** TL;DR 5 says "any static `tabindex`". Implemented: an integer value (`-1`, `0`, `3`); `tabindex="abc"` does not make an element focusable, as in browsers. Covered by the `element-kinds` fixture and the outline test.
3. **`findComponentFile`** is copied into the plugin (Q1 left the choice), not moved to `compiler-shared`.
4. **`setAttribute('tabindex', …)`**: `maskSource` blanks string text, so the argument is read from the original text at the masked offset (same technique as the stack-cli touch-listener scan, `validate.ts:797-827`).
5. **Message wording** differs from the Design example: `<h2 ref="listHeading"> cannot take focus: .focus() on refs.listHeading at page.ts:4 does nothing.`
6. **No file read** when the template has no `ref` at all.
7. **`canTakeFocus` tests** run through the rule fixtures and the outline tests; there is no separate `dom` test file (none exists in the package).

**Claims falsified:** none. The ⚠️ on page-ref camelCase was verified before implementation (`jay-html-compiler.ts:392-393`).

**Summary of deviations:** wiring through the DL#244 `report`; integer-only `tabindex`; copied file lookup; setAttribute argument read from original text; message wording; early exits. None changes what the rule reports beyond item 2.

### Follow-up: refs inside `<jay:…>` instances (2026-12-23)

- **Bug:** a ref inside a headless instance was matched as a page ref. With `<h1 ref="title" tabindex="-1">` on the page and `<h2 ref="title">` inside `<jay:card>`, `refs.title.exec$((el) => el.focus())` warned about the `<h2>`.
- **Cause:** TL;DR 6 lists component tags and headless keys, but not the template inside an instance. The compiler compiles that template with its own refs (`jay-html-compiler.ts:945-976` ✅ verified).
- **Fix:** `refElements` skips an element with a `<jay:…>` ancestor. Native custom elements (`<my-widget>`) are not skipped: refs inside them are page refs.
- **Tests:** new fixture `headless-instance`, failing before the fix; `a11y-validator` 456/456 passing.
- **Claims falsified:** none; the case was missing from the design.

### Moved to the parsed code (DL#284, 2026-12-24)

↩️ Reversed by DL#284: TL;DR 4 ("No TypeScript AST"). `jay-stack validate` now gives validators the parsed component code in `ctx.code`, so the rule no longer reads the file or scans masked text. This also replaces the literal `refs.` match of Q3 and the copied `findComponentFile`. Results are in DL#284, "PR 3".
