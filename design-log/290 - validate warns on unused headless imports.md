# 290 - validate warns on unused headless imports

**Status: [Design]**

## Decisions for the Implementer (TL;DR)

- New `jay-stack validate` **warning** `UNUSED-HEADLESS-IMPORT`: an inline `<script type="application/jay-headless">` import in a jay-html `<head>` whose tag has no `<jay:TAG>` element anywhere in the `<body>`.
- **Tag** = the parser's already-resolved `JayHeadlessImports.contractName` (`as=` ▸ plugin contract name ▸ `paramCase` of a local contract's `name`). No new resolution logic.
- **Used** = any element at any depth in the body whose lowercased `rawTagName` equals `jay:<tag>` — inside `forEach` / `if`, inside another `<jay:X>`'s children, inside a sync-filled region, all count. `<style>` text never counts.
- **Skipped**: keyed imports (`key=` binds page ViewState, not a tag), the built-in Error contract (`plugin="jay-stack" contract="error"`, typing only), imports with `jay-validations="UNUSED-HEADLESS-IMPORT"`. `application/jay-headfull` imports are out of scope.
- Runs on **pages and component templates** (both are in the per-file loop). One warning per unused import, `file` = the jay-html path.
- Message (pinned by the committed repro tests, unchanged):
  `UNUSED-HEADLESS-IMPORT: The headless import contract="<contract attr>" backs <jay:<tag>>, but the body has no <jay:<tag>> element. Remove the import from <head>, or suppress with jay-validations="UNUSED-HEADLESS-IMPORT" on the import. See agent-kit/designer/validation-guide.md.`
- Lives in `packages/jay-stack/stack-cli/lib/validate.ts` as a pure exported `checkUnusedHeadlessImports(jayHtml)`, called in the per-file loop next to `analyzeTagCoverage` / `allow-unused-tags`.
- Warning, not error: exit code and `dev` / `build` are unaffected. Jay's examples produce **0** new warnings.

## Background

A jay-html page declares the headless components it uses as `<script type="application/jay-headless">` imports in `<head>`, and places them as `<jay:TAG>` regions in `<body>` (DL#196). DL#289 (**pending — open PR, not merged yet**) makes `jay-stack sync` carry a design-system template's nested imports into the consuming page. Sync only adds imports; it never removes them.

## Problem

An import can outlive its region:

1. **Agents remove a component** from the body and leave its import in the head. Nothing tells them.
2. **Sync-carried imports** (DL#289, pending): when the region that needed a nested import is removed, the carried import stays.
3. **Hand-written leftovers**: copy-paste, renamed `as=` aliases, abandoned experiments.

An unused import still loads its contract, resolves its plugin and generates a component import, so it costs build work and confuses the next reader (agent or human) about what the page uses. ✅ No warning today: the 3 red tests in `packages/jay-stack/stack-cli/test/validate-unused-headless-import.test.ts` (commit c3946c249) fail.

## Prior Art / Adjacent Mechanisms

- **Tag coverage / `allow-unused-tags`** (`validate.ts:2589-2611`) ✅: warns when a _required contract tag_ of a used import is not bound in the template. It is the inverse question (import used, tag missing) and suppresses through the page's `application/jay-validations` script. It does not detect an import with no region at all.
- **Import-scoped suppression** ✅: `jay-validations="RULE"` on the import is parsed into `suppressedValidations` (`compiler-jay-html/lib/jay-target/jay-html-parser.ts:688`, stored at `:932`) and checked by `isRegionRuleSuppressed` (`validate.ts:1512-1523`), used by `REGION-NOT-LINKED` and `REGION-OVERRIDE-NON-CONTENT`. The new rule reuses this exact mechanism — the suppression belongs on the import being flagged.
- **Rule-id message prefix** ✅: `HTML-CONTENT-TRUST:`, `INLINE-EVENT-HANDLER:` (`validate-html-safety.ts:50,66`), `DEV-ONLY-*:` / `PAGE-VARIANT-*:` (`validate.ts:656-794`) start with the rule id and end with a guide pointer. The pinned message follows this convention, so the tests stay as written.
- **Warnings vs errors** ✅: `runValidate` exits 1 only when `!result.valid` (`run-validate.ts:27-28`); warnings print `Validation passed with N warning(s)…` (`validate.ts:3235-3241`). DL#189 validation during `dev`/`build` fails only on errors (`run-validate.ts:37-40`). CI runs example tests, not a warnings-as-errors gate.
- **Region scope precedent** ✅: `REGION-NOT-LINKED` is page-only (`validate.ts:2224-2229`) because component source templates hand-author their child regions with contract-only imports by design. That reason does not apply here: a component template's import is still expected to back a `<jay:X>` in that template.

## Null hypothesis

_Could an existing primitive cover it?_ `allow-unused-tags` coverage reports nothing for an import with zero regions (it measures tags of contracts, not presence of regions). A guide line ("remove imports when you remove a component") is the second line of defence, and agents skip guides; the deterministic check is cheap and exact. Prevention order: **validation first**, guide row second, no framework change (sync is not taught to delete imports — removal intent is ambiguous and belongs to the author).

## Q&A

- **Q: Why not make sync remove imports?** A: Sync can't tell an import the author still wants (about to add the region back, keyed use) from a leftover. Warning + human/agent decision is safer. Out of scope.
- **Q: Does a sync-added import that is still used warn?** A: No. Sync fills `<jay:X>` regions in place and keeps the wrapper ✅ (`run-sync.ts:4` "first-fill of an empty `<jay:X>` region"; `run-sync.ts:77-88` counts regions by `jay:` tag after sync); carried nested imports back inline `<jay:inner>` elements inside the filled region ⚠️ (assumed from DL#289, pending; covered by test V4).
- **Q: Case sensitivity?** A: Compare lowercased `rawTagName` to `jay:${contractName.toLowerCase()}`. `as=` must already be kebab (`jay-html-parser.ts:670-675`) and local names are `paramCase`d (`:818`) ✅; plugin contract names are kebab by convention ⚠️.
- **Q: An import used only in `<style>` (e.g. a `jay\:card` selector)?** A: Not a use. CSS cannot instantiate a component; the selector is dead too.
- **Q: Component templates?** A: Yes, run there. A leftover in a design-system template is worse — DL#289 sync would carry it into every consuming page. ✅ 0 hits in the examples' component trees today (scan below).
- **Q: Two imports with the same tag?** A: Parser concern, not this rule; each import is checked independently.

## Design

```ts
/** DL#290 — inline headless imports whose `<jay:TAG>` appears nowhere in the body. @internal Exported for testing */
export function checkUnusedHeadlessImports(jayHtml: JayHtmlSourceFile): string[]; // messages
```

1. Collect `usedTags`: walk `jayHtml.body` (all descendants), add `rawTagName.toLowerCase()` for elements starting with `jay:`.
2. For each `imp` of `jayHtml.headlessImports`: skip if `imp.key`, if it is the built-in Error contract, or if `isRegionRuleSuppressed(imp, jayHtml, 'UNUSED-HEADLESS-IMPORT')`. Warn if `!usedTags.has('jay:' + imp.contractName.toLowerCase())`.
3. The message needs the raw `contract=` attribute. `JayHeadlessImports` has `contractPath` (resolved) but not the attribute ⚠️ — add an optional `contractAttr` field in the parser (one line next to `:920`), or recover it in validate by re-reading the head script elements. Prefer the parser field (single source).
4. Error contract detection: reuse `isBuiltInErrorContract` if the import keeps `pluginName`/`contractAttr`, else compare `imp.contract === ERROR_CONTRACT` ⚠️ (verify which is exported).
5. Call site: per-file loop right after the tag-coverage block (`validate.ts:~2611`); push `{ file: relativePath, message }` to `warnings`.

## Verification Criteria

- V1: the 3 red repro tests go green; the 4 guards stay green.
- V2: new tests — import used only inside `forEach`, inside `if`, inside another `<jay:X>`'s children, mixed-case tag; import used only in `<style>` warns; built-in Error import never warns; component template with an unused import warns.
- V3: whole stack-cli suite green (existing exact-warning assertions untouched); `yarn confirm:changed`, then CI.
- V4: sync interaction — a page with a filled `template=` region containing an inline nested `<jay:inner>` plus its carried import: no warning; delete the region: both imports warn.
- V5: examples — `jay-stack validate` in each `examples/jay-stack/*` shows no `UNUSED-HEADLESS-IMPORT`.
- V6 (live): on a QA copy, add an unused import → `jay-stack validate` shows the warning; remove it → warning gone; re-add with `jay-validations="UNUSED-HEADLESS-IMPORT"` → silent. Record output under the workspace's `qa-evidence/`.

## Examples affected

✅ Scratch scan approximating the rule (node-html-parser; same tag rule, skips keyed + Error): `examples/` — 129 jay-html files, 59 headless imports, **0** unused. `packages/jay-stack/stack-cli/test` — 121 files, 55 imports, 3 unused, all in the new fixture folder (`unused-local`, `unused-plugin`, `suppressed`). ⚠️ Tests that build jay-html inline in temp dirs were not scanned; V3 covers them.

## Agent-kit, CHANGELOG, jay-feedback

- **Validation** (this DL): yes — deterministic and exact.
- **Agent-kit**: add a row to the suppression table in `packages/jay-stack/stack-cli/agent-kit-template/designer/validation-guide.md`: `UNUSED-HEADLESS-IMPORT` (warning) | `jay-validations="UNUSED-HEADLESS-IMPORT"` on the import; plus one line under _Common Scenarios_: "removing a component → also remove its head import".
- **CHANGELOG** (`packages/jay-stack/stack-cli/CHANGELOG.md`, `## Unreleased`): `**Feature (DL#290):** jay-stack validate warns UNUSED-HEADLESS-IMPORT for a headless import with no <jay:TAG> in the body; suppress with jay-validations on the import.`
- No framework feature.

## Scope Pre-mortem

- _False positives on a real pattern we missed_ (e.g. an import kept for typing only). Mitigation: suppression on the import; Error contract already excluded; examples show 0.
- _Message needs a field the parser doesn't keep_ (step 3) — small parser change in compiler-jay-html; keep it additive/optional.
- _Scope creep_: auto-fix, sync removal, headfull imports — all out.
- _Noise on downstream projects after upgrade_: warnings only, exit code unchanged; CHANGELOG states it.

## Implementation Plan

1. Resolve ⚠️ in Design steps 3–4 (raw `contract=` availability, Error-contract detection). Add parser field if needed.
2. Add V2 tests (red), then implement `checkUnusedHeadlessImports` + call site → V1, V2 green.
3. V4 sync-interaction test.
4. Guide row + scenario line, CHANGELOG.
5. `yarn confirm:changed`; V5 examples; V6 live check; append Implementation Results; status → [Implemented] with index line.

## Trade-offs

- Warning vs error: an unused import is harmless at runtime; making it an error would break `dev`/`build` for downstream projects on upgrade. Warning + "fix or suppress" policy matches the other hygiene rules.
- Running on component templates adds coverage of the most damaging case (carried by sync) at the cost of a possible warning in a template that intentionally imports for typing — suppressible.
