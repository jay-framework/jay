# 297 — Server target reports unknown-field bindings

**Status:** [Implemented] (live QA passed 2026-12-28: in the smoke-test example, a page with `{notInContract}` makes `jay-stack validate` report the element error plus `[SSR]` and `[Markdown]` errors for the same binding, listed 3 times until DL#294's dedupe lands)
**Builds on:** Design Log #296 (per-file `ServerValidations` collector, Design → Extension), Design Log #253 (server invalid-binding parity), Design Log #193 (`$parent` server message)

## Decisions for the Implementer (TL;DR)

1. **Report at the choke points, not at the `w()` sites.** After a _successful_ parse, the three server choke points `parseServerTemplateExpression`, `parseServerClassExpression`, `parseServerTargetCondition` (✅ `lib/expressions/expression-compiler.ts:704-723`, `:757-765`) report the parsed fragment's own `validations` (unknown field, etc.) to `site.validations`. No server or markdown render site changes how it calls them; the ~20 call sites already pass a `site` (♻️ DL#296 TL;DR 3, ✅ grep `context.validations.at(` in both files).
2. **One report per site; a `$parent` binding reports only the `$parent` message.** The collector keeps only the first report per `(node, part)` key (✅ `expression-compiler.ts:627-633`), so each choke point makes **one** `report` call: `fragment.parentDepth > 0 ? [UNSUPPORTED_TARGET_PARENT_MESSAGE] : fragment.validations`. The fragment's own validations are dropped for `$parent` bindings: they can carry a scope message such as `$parent used but there is no parent scope 1 level(s) up` (✅ review-round-1 probe on the `parent-binding-*` fixtures), and listing it would break the four DL#296 `$parent` tests (exactly one `$parent` message each, ✅ `generate-server-element.test.ts:236-250`).
3. **Stop threading fragment validations that the collector now owns**, or they are listed twice:
   - server conditional `if`: ✅ `jay-html-compiler-server.ts:189` (`renderedCondition.validations`) → `body.validations` only;
   - server headless-instance `if`: ✅ `:410`, `:423-424` (`conditionValidations`) → removed;
   - markdown `if`: ✅ `jay-html-compiler-markdown.ts:267`, `:559` → drop `renderedCondition.validations`;
   - markdown `renderOpen`: ✅ `jay-html-compiler-markdown.ts:344-364` (`validations.push(...fragment.validations)`) → removed; return `Imports.none()` with no validations.
     Grep check for the implementer: after the edit, no result of a `parseServer*` choke point has its `.validations` read anywhere in the two compilers.
4. **Any collected message empties the file**, as for parse failures today (✅ `jay-html-compiler-server.ts:1369-1370`, markdown `:593-594`). No severity split. Rationale: every consumer either throws on any validation (✅ `checkValidationErrors`, `compiler-shared/lib/with-validations.ts:76-82`, used at `stack-server-build/lib/generate-ssr-response.ts:437`, `:512` and `production-build/lib/builder/server-element-compile.ts:69`, `:81`) or only reads `validations` (✅ `stack-cli/lib/validate.ts:2300-2315`, `:2613-2622`; `plugin-validator/lib/validate-route-jay-html.ts:48-50`). The client build already fails on the same file (✅ `rollup-plugin/lib/runtime/generate-code-from-structure.ts:78`). A rendered body next to a validation has no consumer.
5. **Message = the element target's message, unchanged.** `the data field [x] not found in Jay data` plus the optional scope hint (✅ `expression-compiler.ts:231`). It comes from the same `Variables` resolution in both targets, so the text should match the element target's (⚠️ assumed for the `template` rule vs `parseTextBinding` / `parseAttributeBinding`; resolved in Phase 1 by the parity tests). No location is added: element-target messages carry none, and `jay-stack validate` adds the file (✅ `validate.ts:2302-2306`).
6. **`jay-stack validate` will show the message up to three times** per binding (element, `[SSR] …`, `[Markdown] …`) until the sibling cross-target dedupe (PR #290, not merged) lands. This DL does not depend on it and does not change `validate.ts`; the duplicate is cosmetic and the same that parse failures already show today.
7. **Out of scope:** `forEach` accessor validations (already threaded as a returned fragment, ✅ `jay-html-compiler-server.ts:198-199`), async-template validations (✅ `:1107`, `:1133`), `$parent` inside a server `forEach` (♻️ DL#296 TL;DR 9), and element-target style/attribute gaps.

## Background

DL#296 replaced the server/markdown throw with a per-file `ServerValidations` collector fed by the parse choke points. It reports grammar failures and `$parent` bindings. A **successful** parse can still carry non-parse validations on its fragment — e.g. a binding to a field not in the contract. The server render sites wrap only `fragment.rendered` in `w(...)` and drop `fragment.validations` (♻️ DL#253 Problem; ✅ e.g. `:490-500` attribute site). Only `if` conditions were threaded by hand (✅ `:189`, `:424`).

## Problem

`<div data-x="{missing}">` (fixture ✅ `test/fixtures/basics/server-unknown-field-binding`) gives the element target an unknown-field validation, but the server target renders the file with no validation. The current test "keeps rendering a file with an unknown-field binding" (✅ `test/jay-target/generate-server-element.test.ts:252-267`) guards rendering and carries a TODO to assert the element's message. Same gap for text, class and style bindings, and for markdown text/attribute bindings except `renderOpen` (✅ markdown `:355`).

## Prior Art / Adjacent Mechanisms

- **DL#296 collector** — solves it: one choke point, location-keyed dedupe, already reaches every site. DL#296 Design → Extension names exactly this follow-up and its two conditions (stop condition threading; decide whether such files render). This DL answers both.
- **Element target** — threads `validations` on every fragment; the reference for message text (DL#253 parity).
- **Per-site threading** (patch each `w()` site) — rejected by DL#253/DL#296: 13+ sites, a new site can forget it.
- **Shared cause:** none new. This is the same obstacle (`w()` drops validations) DL#296 solved; this DL reuses that fix, it is not a second workaround.

## Q&A

- **Q: Why not keep rendering files whose only messages are unknown fields (severity split)?** A: No consumer uses the body in that case (TL;DR 4). A split adds a second result shape for no reader. Revisit if a consumer starts rendering SSR output despite validations.
- **Q: Does the pre-parse / render double parse report twice?** A: No. Every parse of one binding uses the same `(node, part)` key (♻️ DL#296 TL;DR 7, ✅ `:1182`, `:1225-1226`, `:1250-1259`), so the first report wins. The `:226` forEach pre-parse uses `forEachVariables`, the same scope as the forEach body render, so the scope hint matches.
- **Q: What about `hasDynamicAttributeBindings` (pre-scan)?** A: It calls the same choke points with the same keys (✅ `:1216-1240`), so an unknown field in an attribute is reported from the pre-scan first and the render's report is dropped. Same message.
- **Q: Order of messages?** A: Unknown-field and parse messages now share one channel, in first-report order (mostly document order). `rendered.validations` (forEach accessor, html-content, async) still come first (♻️ DL#296 Trade-offs). The existing test `keeps an earlier unknown-field validation before an invalid binding` (✅ test `:220-235`) pins `[unknown, parse]`; the `if` on `<span>` is parsed before `<b>`'s text, so the order holds (⚠️ assumed; the test is the check).
- **Q: Does the hydrate target change?** A: No. `parseServerCondition` (✅ `:749-751`) returns validations on the fragment and is not a reporting choke point.

## Design

### `expression-compiler.ts`

```ts
/** DL#297: report a successful parse's own validations and a `$parent` binding in one call. */
function reportServerFragment<T>(
  fragment: RenderFragment,
  parsed: T,
  startRule: ServerStartRule,
  site: ServerBindingSite,
): T {
  const isParentBinding = fragment.parentDepth > 0;
  const messages = isParentBinding ? [UNSUPPORTED_TARGET_PARENT_MESSAGE] : fragment.validations;
  if (messages.length > 0) site.validations.report(site, messages);
  return isParentBinding ? (serverPlaceholderFor(startRule) as T) : parsed;
}
```

Replaces `guardServerParentBinding` (✅ `:661-670`) at its three callers (✅ `:711`, `:722`, `:764`; the choke points themselves are at ✅ `:704-712`, `:715-723`, `:757-765`). The `$parent` branch behaves exactly as today's guard, so the DL#296 `$parent` tests stay green unchanged. On a grammar failure `doServerParse` returns the placeholder, whose fragment has no validations and depth 0 (✅ `:654-658`), so nothing is reported twice. The non-placeholder return keeps the fragment's `validations` (harmless once TL;DR 3 removes every reader).

Report only when `messages` is non-empty: a report with `[]` would still claim the key and could hide a later real report for it (✅ `report` marks the key before pushing, `:628-631`).

### `jay-html-compiler-server.ts` / `jay-html-compiler-markdown.ts`

Only the threading removals in TL;DR 3. Result checks unchanged.

## Verification Criteria

Write every test red first against the current lib (`git stash push -- packages/compiler/compiler-jay-html/lib`), record the red output in Implementation Results.

1. **Existing TODO test becomes the parity test** (`generate-server-element.test.ts:252-267`): rename to `reports an unknown-field attribute binding like the element target`; assert `serverFile.validations` `toEqual(elementFile.validations)`, `toHaveLength(1)`, `validations[0]` `toMatch(/^the data field \[missing\] not found in Jay data/)`, `serverFile.val` `toEqual('')`. The `generated-server-element.ts` expected fixture for it is deleted (no longer rendered). Red today: 0 messages.
2. **Text, class, style bindings** — new fixtures `basics/server-unknown-field-text` (`<span>{missing}</span>`), `-class` (`<b class="{missing ? 'a' : ''}">`), `-style` (`<i style="color: {missing}">`): each asserts server `toEqual(elementFile.validations)`, length 1, `val === ''`.
3. **Condition reported once** — existing `unknown-field-before-invalid-binding` stays green unchanged (exactly 2; guards against double listing from TL;DR 3). New `basics/server-unknown-field-if-only` (`<span if="nosuch">a</span>`): exactly `['the data field [nosuch] not found in Jay data']`, `val === ''` (today it renders — red on `val`).
4. **`$parent` + unknown field on one binding** — `basics/parent-and-unknown-field` (`<div><span>{$parent.missing}</span></div>`): server `validations` `toEqual([UNSUPPORTED_TARGET_PARENT_MESSAGE])` (exactly 1; TL;DR 2 reports only the `$parent` message whatever the fragment carries), `val === ''`. Green before and after; it guards TL;DR 2 against a future merge of the two message lists.
5. **Same binding pre-parsed and rendered, and nested scopes** — each exactly the element target's messages, `val === ''`:
   - `basics/server-unknown-field-forEach-sole-text` (`<li forEach="items" trackBy="id">{missing}</li>`): exactly 1 (pre-parse `:226`/`:980` + render share a key);
   - `basics/server-unknown-field-forEach-attribute` (`<li forEach="items" trackBy="id" class="{missing}">a</li>`): exactly 1 (pre-scan + render share a key; item scope);
   - `basics/server-unknown-field-headless-prop`: a headless instance with one prop bound to a field not in the page contract: exactly the element target's messages (⚠️ the prop site path is not traced here; Phase 1 traces it before writing the expected value from the element target).
     5b. **Negative control** — an existing headless-contract fixture that binds valid slow and fast fields (one already asserting `serverFile.validations` `toEqual([])` in `generate-server-element.test.ts`, plus the same file through `generateMarkdownElementFile`): `validations` `toEqual([])` in both targets after the change.
6. **Markdown** — `generateMarkdownElementFile` on fixtures from 1 and 3 plus a markdown-kept attribute (`<a href="{missing}">`): each exactly the element target's messages (length 1), `val === ''`. The `renderOpen` case guards TL;DR 3's removal (would be 2 without it).
7. **No regressions:** `yarn confirm:changed` green; all DL#296 tests unchanged.

## Scope Pre-mortem

- _"A real project's SSR now fails on a file that used to render."_ → Only files whose client build already fails (TL;DR 4); intended.
- _"`jay-stack validate` lists the message three times."_ → Known (TL;DR 6), fixed by the sibling dedupe effort; do not add dedupe here.
- _"Messages listed twice."_ → TL;DR 3 + criteria 3 and 6.
- _"forEach `$parent` / async gaps."_ → unchanged, ♻️ DL#296 follow-ups.

## Implementation Plan

1. Resolve ⚠️ in TL;DR 5 and Q&A (order) by writing criteria 1–6 tests first; run red; record.
2. `reportServerFragment` in `expression-compiler.ts`; remove `guardServerParentBinding`.
3. Remove the four threadings (TL;DR 3).
4. Update tests' green state, delete `test/fixtures/basics/server-unknown-field-binding/generated-server-element.ts` (in this phase, together with step 3, since criterion 1 is red until then), update the DL#296-era comment at `generate-server-element.test.ts:252-258`.
5. CHANGELOG (`packages/compiler/compiler-jay-html/CHANGELOG.md`, under `## Unreleased`): `- **Fix (DL#297):** the server and markdown targets report bindings to fields not in the contract, with the element target's message; such files get empty output, like other invalid bindings.`
6. Status → [Implemented] in this log and the index; Implementation Results.

## Examples

✅ `<div data-x="{missing}">` → element: `['the data field [missing] not found in Jay data']`; server: same list, `val: ''`; `jay-stack validate`: element line + `[SSR] …` + `[Markdown] …` (until dedupe).

❌ Adding `fragment.validations` into each `w(...)` call — the per-site model DL#253 rejected.

## Trade-offs

- **Empty output vs partial render:** simpler single rule; loses a body nobody consumes.
- **Choke-point side channel vs fragment threading:** covers all sites, new sites included; the fragment still carries its validations but no compiler reads them (enforced by the grep in TL;DR 3).

## Agent Feedback Loop (jay-feedback)

**Neither.** This closes a `jay-stack validate` parity gap: the SSR and markdown targets now report what the element target reports. The validation already exists in the element target; this makes the server and markdown targets agree with it. No new pattern for agents to learn. The unknown-field message is already actionable as written.

## Implementation Results

**Baseline:** after a root `yarn build` (stale `dist` cleared), compiler-jay-html 978 passed / 1 expected fail / 4 skipped.

**Red first** (lib stashed): the 12 new tests gave 10 failed, 2 passed (criterion 4 `$parent` + unknown field and criterion 5b negative control, green by design).

**Green:** compiler-jay-html 989 passed / 3 expected fail / 4 skipped (996). Downstream with the rebuilt package: dev-server hydration 775/775, production-build 126/126, stack-server-build 70/70, stack-cli 405/405.

**Implemented as designed:** `reportServerFragment` replaces `guardServerParentBinding` at the three choke points; the four threadings in TL;DR 3 are removed (markdown `renderOpen` no longer keeps a `validations` local). Grep check: no `parseServer*` result's `.validations` is read in the server or markdown compiler. The `basics/server-unknown-field-binding` server fixture is deleted.

**Deviations:**

1. Criterion 5, headless prop: the server target never parses headless instance props (it reads the instance ViewState by key), so no choke point sees `productId="{missingId}"`. Kept as an `it.fails` test documenting the gap. Follow-up, not fixed here.
2. Criterion 6: the markdown target drops non-kept attributes (`data-x`) without parsing them, so fixture 1 reports nothing in markdown. Kept as an `it.fails` test; markdown criterion 6 uses `server-unknown-field-text` instead. Follow-up, not fixed here.
3. Criterion 2 class fixture uses `{missing ? a}`: the quoted form `{missing ? 'a' : ''}` is not class-expression grammar and reports a parse failure instead.

**Claims falsified:**

- Criterion 5 ⚠️ (headless prop site) — there is no server prop parse site.
- Criterion 6 implied markdown parses every attribute binding — it parses only kept attributes.
- TL;DR 5 ⚠️ (template-rule message matches the element target) and Q&A order ⚠️ — confirmed, not falsified.

**Gate:** `yarn confirm` passed on the first run (exit 0; no dev-server timing flakes).

**Live check (2026-12-28):** in the smoke-test example, a page with `{notInContract}` makes `jay-stack validate` report the element error plus `[SSR]` and `[Markdown]` errors for the same binding (3 entries until DL#294's dedupe lands).
