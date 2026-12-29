# 294 — `jay-stack validate` dedupes identical target validations

**Status:** [Implemented]
**Package:** `@jay-framework/stack-cli` (`validate` command only; no compiler change)

## Decisions for the Implementer (TL;DR)

1. **One helper, used by both branches.** Extract `collectTargetValidations(relativePath: string, parsed: JayHtmlSourceFile): ValidationError[]` (`parsed` = `parseJayFile(...).val`; ✅ type imported at `validate.ts:40`, `ValidationError` at `:113`) in `packages/jay-stack/stack-cli/lib/validate.ts`. It runs the three targets (element, SSR, Markdown) and returns the deduped errors. The `compileOnly` branch (✅ `validate.ts:2286-2315`) and the main branch (✅ `validate.ts:2588-2632`) both call it, so the three-target logic exists once.
2. **Dedupe on identical raw message text within one file, never by rule or error code.** Group by the raw validation string (before any prefix) across the three targets' `validations` arrays.
3. **Output rules:**
   - Message reported by the **element** target → shown once, **unprefixed**, with `suggestion: unimportedTagSuggestion(message, parsed)` (as today, ✅ `validate.ts:2297`, `:2601`).
   - Message reported **only** by non-element targets → one entry, prefixed with the reporting targets in fixed order SSR, Markdown: `[SSR] msg`, `[Markdown] msg`, or `[SSR, Markdown] msg`. No suggestion (as today).
   - Different messages are all kept. Order = first occurrence **across targets**: all element messages, then new SSR ones, then new Markdown ones. This is not source order.
4. **Verbose logging keeps its meaning:** the file is "failed" when the helper returns any error. Today the main branch logs ❌/✓ from the element target only (✅ `validate.ts:2607-2611`) while `compileOnly` uses all three (✅ `:2316-2320`); both now use the helper's result. This alignment is **intended**: a file with only SSR/Markdown errors now shows ❌ in the main branch.
5. **No agent-kit guide, no new validation rule.** This fixes the output of existing validations; it introduces no pattern an agent must learn and nothing new to catch (see §Prevention order).

## Background

`validateJayFiles` (✅ `validate.ts:2149`) compiles each `.jay-html` with three generators imported from the compiler (✅ `validate.ts:30-32`): `generateElementFile`, `generateServerElementFile`, `generateMarkdownElementFile`. Element validations are pushed unprefixed, SSR validations with `[SSR] `, Markdown with `[Markdown] ` (✅ `:2292-2314`, `:2595-2631`).

DL#253 made the server target produce **the same message text** as the element target for an invalid binding, by calling the element target's own parse (♻️ DL#253 TL;DR §4).

## Problem

One invalid binding now yields two errors with the same text, e.g.

```
error  pages/home/page.jay-html  <msg>
error  pages/home/page.jay-html  [SSR] <msg>
```

The user sees the same finding twice and the error count is doubled. Ongoing work will make more targets emit identical messages (SSR reporting all invalid bindings and unknown fields; element target reporting invalid style bindings), so the duplication grows.

## Prior Art / Adjacent Mechanisms

- The prefixes exist to say _which target_ failed when only some do (e.g. headless-instance templates compiled only for SSR, ✅ comment at `validate.ts:2613-2614`). The design keeps that information whenever it is not redundant.
- Null hypothesis — drop the SSR/Markdown prefixes, or skip SSR when element fails: rejected. A message that only SSR reports would lose its target, and skipping would hide SSR-only findings in the same file.
- Dedupe by rule/code: rejected. Validations are plain strings (✅ `generatedFile.validations` iterated as strings, `:2292`); there is no rule id to key on, and text equality is exactly the duplication the user sees.

## Q&A

- **Q: Why compare raw text and not prefixed text?** A: the prefix is what we add; the compilers return identical raw strings.
- **Q: Across files?** A: no — scope is one file; the same message in two files is two findings.
- **Q: Same message twice from one target?** A: also collapsed to one (the group key is the text). ⚠️ assumed no target intentionally repeats a message for distinct locations; messages carry their own location text when it matters.

## Design

```ts
type TargetName = 'SSR' | 'Markdown';

function collectTargetValidations(
  relativePath: string,
  parsed: JayHtmlSourceFile,
): ValidationError[] {
  const element = generateElementFile(
    parsed,
    RuntimeMode.MainTrusted,
    GenerateTarget.jay,
  ).validations;
  const byTarget: [TargetName, string[]][] = [
    ['SSR', generateServerElementFile(parsed).validations],
    ['Markdown', generateMarkdownElementFile(parsed).validations],
  ];
  // ordered map: message -> { fromElement, targets }
  // element first, then SSR, then Markdown; insertion order = first occurrence
  // emit: fromElement ? unprefixed + suggestion : `[${targets.join(', ')}] ${msg}`
}
```

Helpers stay small (build the ordered map; format one entry). Types reuse `ValidationError` (✅ `validate.ts:113`) and `JayHtmlSourceFile` (✅ `:40`).

## Verification Criteria

Unit tests in `packages/jay-stack/stack-cli/test/` (style of `validate.test.ts`, fixtures under `test/fixtures`):

1. New fixture `test/fixtures/validate/dedupe-invalid-binding/`: a page with one invalid binding that element and SSR both report → **exactly one** error, unprefixed (red today: two).
2. New fixture `test/fixtures/validate/dedupe-ssr-only/` (or a formatter unit test if no page triggers an SSR-only message): one error with `[SSR] ` prefix.
3. Two distinct invalid bindings → two errors, in first-occurrence-across-targets order (element messages first).
4. Same assertions under `compileOnly`.
5. Unit test for the formatter: message from SSR and Markdown only → `[SSR, Markdown] msg`.
6. Verbose: a file with only an SSR error logs ❌ in the main branch.

Live QA: run `jay-stack validate` on a real example page with a bad binding injected (in a scratch copy) before and after; record the CLI output in the workspace `qa-evidence/`.

## Scope Pre-mortem

- Compiler messages that differ by a trailing detail between targets will **not** dedupe — correct by design; parity is the compiler's job (DL#253 line of work), not this helper's.
- No stack-cli test asserts `[SSR]` or `[Markdown]` today (✅ grep of `packages/jay-stack/stack-cli/test` → no matches), so no existing expectation changes.
- Out of scope: warnings, other validate checks, `jay-stack` build/dev output.

## Prevention order

This change is itself a fix to validation output. Agent-kit guide: **none** — nothing new for an agent to learn; the visible effect is fewer, clearer errors. New validation: none.

## Implementation Plan

1. Write tests 1–5 (red for 1, 4, 5).
2. Add `collectTargetValidations` + formatter; replace both blocks; switch verbose ❌/✓ to the helper result.
3. `yarn test` in stack-cli, then `yarn confirm`.
4. CHANGELOG (`packages/jay-stack/stack-cli/CHANGELOG.md`, `## Unreleased`): "**Fix (DL#294):** `jay-stack validate` reports a binding error once when several compile targets report the same message; target prefixes remain only for target-specific messages, combined as `[SSR, Markdown]` when both report it." No version bumps.
5. Live QA, then update this log's status and index line.

## Examples

Before:

```
pages/home/page.jay-html  invalid expression [foo..bar] ...
pages/home/page.jay-html  [SSR] invalid expression [foo..bar] ...
```

After:

```
pages/home/page.jay-html  invalid expression [foo..bar] ...
```

SSR-only and SSR+Markdown-only findings: `[SSR] ...`, `[SSR, Markdown] ...`.

## Trade-offs

- Text equality is simple and generic but sensitive to wording drift between targets; accepted, since drift is a compiler parity bug that should stay visible.
- Combined prefix `[SSR, Markdown]` is a slight format change for scripts parsing `[Markdown] `; acceptable for a human-facing CLI.

## Implementation Results

- **Code:** `packages/jay-stack/stack-cli/lib/validate.ts` — exported `mergeTargetValidations` (pure: ordered map message → reporting targets, then format) + private `collectTargetValidations` (runs the three generators, attaches `stage: 'generate'` and, for element messages only, `unimportedTagSuggestion`) + `logFileResult`. Both the `compileOnly` and main branches call it; verbose ❌/✓ now uses its result in both.
- **Tests:** new `test/validate-dedupe-target-validations.test.ts` with fixtures `dedupe-invalid-binding` and `dedupe-two-invalid-bindings`. Red first: 9/9 failed (single binding produced 3 errors — unprefixed, `[SSR] `, `[Markdown] `). After: 9/9 green; stack-cli suite 414/414.
- **Deviations:**
  - VC2 (SSR-only) and VC5 are covered by `mergeTargetValidations` unit tests, not a fixture: no page was found where only SSR reports a message (in the two-binding fixture SSR reports only the first binding, which the element target also reports).
  - VC6 (verbose ❌ for an SSR-only file) has no dedicated test for the same reason; the logic is the shared `targetErrors.length > 0` check.
  - The formatter is exported (`mergeTargetValidations`, returning `{ message, fromElement }`) so it can be unit-tested.
- **Claims falsified:** none. Observation: SSR currently reports only the first invalid binding per file (two-binding fixture) — the separate "SSR reports all invalid bindings" effort; this change dedupes correctly either way.
- **Live QA:** done on the fake-shop products page with `{name ^= 'x'}` injected. Before: the message reported 3× (unprefixed, `[SSR]`, `[Markdown]`), "3 error(s)". After (85666e520): 1× unprefixed, "1 error(s)". Evidence in the workspace `qa-evidence/fake-shop-bad-binding/` (before.txt, after.txt; not committed).
- **Review round 1 nits:** helpers moved below `ValidationWarning`; reporter names are shared constants.
