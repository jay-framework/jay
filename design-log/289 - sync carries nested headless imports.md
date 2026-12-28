# Design Log #289 — `sync` carries nested headless imports

Status: **[Implemented]** — Phases 0–5 implemented; Verification 4 (live check) passed. Extends DL#196 §5 (sync) and reverses one DL#196
decision: "the page must declare every nested import" (see Background).

## Decisions for the Implementer (TL;DR)

1. **`jay-stack sync` merges a flattened template's `<head>` headless imports into the page `<head>`.**
   Every `<script type="application/jay-headless">` in a template that sync actually flattens (directly or
   transitively) is carried into the page, with relative `contract=` / `template=` / `src=` paths re-based
   from the template's folder to the page's folder. `plugin=` imports are copied verbatim (attributes and
   YAML props body).
2. **Nested design-system regions resolve through the template's own imports.** The
   contract→template map in `buildMaterialiseOptions` grows while sync runs: when `loadTemplate` reads a
   template, its `template=` imports (re-based) join the map, so a nested `<jay:Y>` the page never declared
   is re-flattened from its source. No engine change — `materialise` already loads a template before it
   recurses into its body (✅ `materialise.ts:155` load, `:206` recurse; ✅ review probe: growing the map
   inside `loadTemplate` against the built `materialise` re-flattened an undeclared nested region).
   When the page imports a tag **without** `template=` and a template imports the same identity **with**
   `template=`, the template's `template=` fills the map for that tag (same identity, so no conflict).
3. **All logic stays in `stack-cli`.** `@jay-framework/compiler-inline-composition` has **no public API
   change**: `LoadedTemplate`, `MaterialiseOptions`, `MaterialiseResult` stay as they are. The compiler
   stays strict: a flattened page must stand alone (its own head declares every `<jay:X>` it contains).
4. **One namespace: the page head.** The region tag name (`as=` if present, else the plugin `contract=`,
   else `paramCase(contract.name)`) is the identity key. Same tag + same source → dedupe (skip). Same tag +
   different source → **sync error**, the page is not written. No per-template scoping.
5. **Keyed imports (`key=`) are not carried.** A key binds a page-level data namespace and backs no inline
   `<jay:X>` tag; sync reports a warning naming the template and key, and skips it.
6. **No removal.** When a template stops nesting a component, sync leaves the now-unused import in the
   page. Sync cannot tell a sync-added import from one the author wrote, and we add no provenance marker.
7. **Idempotent.** A second sync of a synced page adds nothing (dedupe) and reports `changed: false`.
8. **Validate: only `checkRegionRecursion` changes.** It switches to the growing map, so it also finds
   cycles that pass through a template-only import. The drift checks are unchanged (after sync, carried
   imports are page imports, so their page-import loops already cover them). Validate stays a check; it
   does not carry imports. Its existing compile error for a bare `<jay:X>` gains a hint: "run `jay-stack sync`".
9. **Fix the repro fixture first.** The plugin import body in `header-cart.jay-html` uses a `props:`
   wrapper. Jay's real format is a **flat** YAML map of props (✅ `jay-html-parser.ts:697-707`, confirmed by review, loads the
   body and turns each top-level key into a prop; DL#156; real usage
   `examples/jay-stack/smoke-test/agent-kit/designer/markdown-usage.md:42-45` has `contentDir: ./content`
   directly). Body becomes `size: small`; the test expects `'size: small'`.

## Background

DL#196 replaced reference-based composition with **validated inline composition**: a page imports a
component with `application/jay-headless` + `template=`, and `jay-stack sync` copies (flattens) the
template body into the page's `<jay:X>` region, transitively, with `@scope` CSS. `materialise` (in
`compiler-inline-composition`) is the pure engine; `stack-cli/lib/materialise-context.ts` wires it to the
file system and is shared by `sync` and `validate`.

DL#196's implementation chose that **the page declares every nested import**:

- ♻️ DL#196 Phase 4h, Batch 3 (lines ~1050-1058): "a nested `<jay:X>` inside a flattened region must have
  its import declared in the **page** head" — fixtures `8i`/`8m` (header nesting a plugin widget) and `8j`
  declare both imports in the page.
- ♻️ DL#196 Phase 5 (lines ~1158-1162): the smoke `section` page "declares both the no-code `card` … and
  the coded `button` … because its flattened body transitively contains `<jay:button>`".
- ✅ `materialise-context.ts:23-28` doc comment: "both the page and any nested design-system element it
  declares must carry a `template=` import".
- ✅ Agent-kit `stack-cli/agent-kit-template/designer/design-system-guide.md:259-263`: "the page must
  also carry a `template=` import for each nested element so it resolves".

This log **reverses** that decision for sync (✅ review confirmed the DL#196 index line carries the
reversal mark) (decision 1-2): sync supplies the nested imports, so the page
author does not hand-copy them. The compiler-side half of the DL#196 decision (a page's head must declare
each `<jay:X>` it contains) **stands**.

## Problem

A tool generated a page that embeds a header component which nests a cart indicator. The page declares
only the header (`template=`) and runs sync. Sync flattens the header body — including
`<jay:cart-indicator>` — but not the header's `<head>` import for it. The page then fails to compile:

- client: `<jay:cart-indicator> does not match any imported headless contract or headful component`
- SSR: `data field … not found`

Two code facts cause it (✅ verified):

1. `buildMaterialiseOptions` (`materialise-context.ts:39-45`) seeds `nameToPath` only from the **page's**
   `template=` imports. A nested `<jay:logo>` whose `template=` import lives only in the header's head gets
   `resolveTemplate → null`, so `fillRegions` (`materialise.ts:145-146`) leaves the stale authored copy.
2. `loadTemplate` (`materialise-context.ts:49-58`) returns only `<body>` and `<style>`; the template's
   `<head>` scripts are dropped, so nothing can carry them.

Repro: commit `58286d73f`, `stack-cli/test/run-sync.test.ts`, describe "syncPageContent — nested headless
imports of flattened templates" — 4 red (plugin import carried, path re-base, nested region flattened,
page compiles) + 1 guard (no duplicate when the page already declares it).

## Prior Art / Adjacent Mechanisms — null hypothesis first

| Mechanism                                                                         | What it shows                                                                                                                                               | Reuse?                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mergeScopeCss` (✅ `run-sync.ts:111`, doc comment `:97-110`)                     | sync already merges template-derived content (the `@scope` CSS) into the page `<head>` non-destructively and idempotently, leaving page-owned content alone | ✅ the precedent: head import merge follows the same "add what is missing, never rewrite what the page owns" rule, as a sibling function                                                                       |
| Headfull import hoisting (docs, `jay-html.md`; legacy `application/jay-headfull`) | an older model where a child's imports were reached through the child file at compile time                                                                  | ❌ that was the reference-based model DL#195/#196 retired; we keep the page standalone                                                                                                                         |
| `materialise` purity (DL#196 §5)                                                  | engine gets `resolveTemplate`/`loadTemplate` injected; no I/O                                                                                               | ✅ kept: all new state lives in the injected closure                                                                                                                                                           |
| `getJayHtmlImports` (`jay-html-parser.ts:1547-1553`)                              | returns `src` of `application/jay-headfull` scripts only, for rollup dependency tracking                                                                    | ❌ wrong script type and no attributes/body; we need full headless import elements. Not extended (different consumer, different reason to change)                                                              |
| `parseJayFile` headless import parsing (`jay-html-parser.ts:650-920`)             | full semantic parse; loads contracts, plugins                                                                                                               | ❌ for templates: async, resolves plugins relative to the project, and fails on a plugin that is not installed. We need a syntactic read of the script element plus one contract `name:` read for the tag name |
| DL#205 `as=` alias                                                                | tag name = `as` when present (`jay-html-parser.ts:823`)                                                                                                     | ✅ same rule for the identity key                                                                                                                                                                              |
| DL#208 prettify protects multi-line script bodies                                 | a carried YAML body survives `prettifyHtml`                                                                                                                 | ✅ relied on; covered by a test                                                                                                                                                                                |

**Null hypothesis — why not elsewhere?**

- **Compiler resolves nested imports through `template=`.** Rejected: a flattened page must stand alone;
  compiling it must not read other templates (the DL#196 contract; the parser no longer reads component
  templates, ♻️ DL#196 Phase 4h). It would also make drift in a template silently change a page's imports.
- **Validate adds the imports.** Rejected: validate is a check, not a writer. It keeps reporting the error,
  now with a "run `jay-stack sync`" hint.
- **Leave it to callers (the editor/agent hand-copies imports).** Rejected: every caller re-implements
  path re-basing, dedupe and recursion — exactly what sync already walks. It is fragile and couples tools to
  jay internals. The agent-kit currently tells agents to do this by hand; we remove that instruction.

## Questions and Answers

- **Q1. Per-template scoped name maps, or one global map?** — One global map. The page head is one
  namespace; the compiler needs one import per tag. A conflict is a real error the author must resolve
  (usually with `as=`, DL#205).
- **Q2. Which head scripts are carried?** — Only `application/jay-headless` without `key=`.
  `application/jay-data` is the template's own contract (not carried). Styles are already handled by
  `mergeScopeCss`.
- **Q3. Keyed imports?** — Skipped with a warning (decision 5). ⚠️ assumed no current design-system
  template relies on a keyed import; the warning makes the case visible if one does.
- **Q4. Removal when a template drops a nested component?** — Not done (decision 6). ⚠️ assumed an unused
  keyless headless import is harmless at compile and render — verified by a new test in Phase 2; if it
  fails, we revisit with a provenance marker. _Revisit if:_ stale imports accumulate in real projects.
- **Q4b. Unused keyless import — evidence so far.** ✅ review probe: an unused keyless local import compiles
  clean through `parseJayFile` + `generateElementFile` + `generateServerElementFile`. An unused **plugin**
  import at SSR is compile-verified only (⚠️); the Phase 2 test stays and the live check adds one.
- **Q5. Transitive depth and cycles?** — Imports are collected from every template `loadTemplate` reads,
  at any depth. Cycles are already stopped by `fillRegions`' stack (`materialise.ts:148-153`); a template
  is loaded at most once per branch, and imports dedupe by tag, so collection terminates.
- **Q6. Page that already fails to parse (body already flattened, import missing)?** — Out of scope.
  `runSync` refuses a page with parse validations (`run-sync.ts:266-270`). Fix is by deleting and
  re-dropping the region, or adding the import by hand. Not changed here.
- **Q7. Which pages does sync touch?** — Unchanged: pages with at least one page-declared `template=`
  region (`countDesignSystemRegions`, `run-sync.ts:79-96`).

## Design

### 1. `materialise-context.ts` — a recursive, collecting context

`buildMaterialiseOptions` returns the same `MaterialiseOptions` plus a way to read the collected imports.
New shape (stack-cli internal, not exported from the package entry):

```ts
export interface MaterialiseContext {
  options: MaterialiseOptions;
  /** keyless headless imports of every template loaded so far, re-based to the page folder */
  nestedImports(): CarriedImport[];
  /** warnings (skipped keyed imports) and errors (tag conflicts) found while loading */
  warnings: string[];
  errors: string[];
}

interface CarriedImport {
  tagName: string; // as= | plugin contract= | paramCase(contract name)
  identity: string; // "plugin:<plugin>:<contract>" | "local:<abs contract path>"
  attributes: Map<string, string>; // re-based, in source order
  body: string; // YAML props body, verbatim (dedented on write)
  fromTemplate: string; // abs path, for messages
}
```

- Seeding (unchanged rule, `:39-45`): page `template=` imports → `nameToPath`; page imports also seed a
  `pageTags` map (tag → identity). Tag from `jayHtml.headlessImports[].contractName` (the `as=`-aware tag,
  ✅ `jay-html-parser.ts:818-823`). Identity is **not** taken from the parsed import, because for a plugin
  import its parsed contract name holds the `as=` alias; instead the page head is read with the same
  syntactic reader as templates (`collectHeadImports` over the page's raw `<head>` attributes:
  `plugin=` + `contract=` → `plugin:<p>:<c>`, else `local:<abs contract path>`).
- `loadTemplate(absPath)` (replaces `:49-58`): parse the file once, return `{ body, css }` as today, and
  call `collectHeadImports(root, path.dirname(absPath))`:
  - for each `head script[type="application/jay-headless"]`:
    - `key=` present → push warning `template <rel> declares keyed import key="<k>"; keyed imports are not
carried into pages`, skip.
    - re-base `contract` (when not a plugin import), `template`, `src` with
      `path.relative(pageDir, path.resolve(templateDir, value))`, prefixed `./` when it does not start with
      `.`; POSIX separators.
    - tag name: `as` → else plugin `contract` → else `paramCase(name)` from the contract file YAML (read
      through the injected `readFile`; unreadable → error `cannot read contract … imported by <template>`).
    - conflict check against `pageTags` and earlier carried imports: same tag + same identity → skip;
      same tag + different identity → error `<jay:<tag>> is imported by <template> from <a> but the page
already imports it from <b> — use as= to rename one`.
    - if it has `template=`, add `tag → abs template path` to `nameToPath` when the tag is not yet in
      the map — including when the page imports the same identity without `template=` (the template's
      `template=` fills the gap, so the nested region is flattened).
- `resolveTemplate` is unchanged in shape; it now sees the grown map. Ordering: `fillRegions` loads a
  region's template (`materialise.ts:155`) before computing child `to` (`:183`) and recursing (`:206`), so
  the nested names are in the map when needed. ✅ verified by reading; covered by test "flatten a nested
  design-system region the page did not pre-declare".

### 2. `run-sync.ts` — merge imports into the head

In `syncPageContent` (`run-sync.ts:56-74`), after `materialise` and before `mergeScopeCss`:

```ts
const ctx = buildMaterialiseContext(pageDir, jayHtml, readFile, { preserveOverrides: true });
const { html, css, errors } = materialise(rawPage, ctx.options);
const allErrors = [...errors, ...ctx.errors];
const withImports = mergeHeadImports(html, ctx.nestedImports());
const merged = mergeScopeCss(withImports, css);
```

`mergeHeadImports(html, imports)` — pure, sibling of `mergeScopeCss`:

- skip any import whose tag the page head already declares (re-read from `html`, so a page-authored
  import always wins);
- insert the rest right after the last existing `application/jay-headless` script in `<head>` (else at
  the end of `<head>`), in collection order (depth-first, template source order) — deterministic;
- write the body on its own lines indented like the attributes; DL#208 keeps multi-line bodies intact.

`SyncPageResult` gains `warnings: string[]`; `runSync` (`run-sync.ts:277-283`) logs them in yellow and
does not fail. Errors keep today's behaviour: logged, file not written, exit 1.

**Idempotence:** on re-sync, the carried imports are page imports, so `pageTags` contains them and
nothing is added; `changed` stays false (existing prettified compare, `:71-72`).

### 3. `validate.ts`

- `checkRegionRecursion` (`validate.ts:1716-1725`) switches to `buildMaterialiseContext(...).options`.
  Effect: cycles through template-only `template=` imports are now detected (before, such a nested region
  was simply not resolved). Regression test added.
- `checkRegionDrift` and the CSS / donut / require-ref checks (✅ `validate.ts:1111,1170,1237,1305,1369`
  loop over the page's `template=` `headlessImports`, no resolver): **unchanged**. After sync, carried
  imports are page imports, so these loops already cover them.
- No new rule. The existing compile error for a bare `<jay:X>` on a page that has a `template=` region
  gets the suggestion "run `jay-stack sync` to add the imports its templates declare" in the `suggestion`
  field (DL#196 "drift remediation moves to the suggestion field").

### 4. Public API

- `@jay-framework/compiler-inline-composition`: **none**.
- `@jay-framework/stack-cli`: `syncPageContent` result gains `warnings` (marked `@internal`, tests only).
  CLI output gains warning lines. No new flags.

## Verification Criteria

1. The 5 repro tests in `run-sync.test.ts` ("nested headless imports of flattened templates") pass, with
   the fixture body corrected to `size: small` and the assertion to `'size: small'`.
2. New tests (all in `stack-cli/test`):
   - re-sync of the synced `header-page` → `changed: false`, imports unchanged (idempotence);
   - `as=` alias import in a template is carried with its alias and resolves `<jay:<alias>>`;
   - tag conflict (page imports `badge` from A, template from B) → error, page not written;
   - keyed import in a template → warning, not carried, no error;
   - depth 3 (`page → section → card → button`, only `section` declared by the page) → all three imports
     carried, page compiles;
   - cycle through a template-only import (`a → b → a`, `b` declared only in `a`) → `checkRegionRecursion`
     returns the cycle error (validate regression);
   - unused keyless import left on a page compiles with no validations (Q4 assumption);
   - multi-line YAML body (two keys) survives sync (DL#208);
   - page imports `logo` without `template=`, the header template imports the same identity with
     `template=` → nested `<jay:logo>` is flattened, no conflict error;
   - page-side plugin identity uses raw head attributes: page imports a plugin contract with `as=`, a
     template imports the same plugin contract with the same `as=` → dedupe, no conflict.
3. `yarn confirm` green in jay.
4. **Live check:** copy `examples/jay-stack/design-system-demo` (or the repro fixture folder as a project)
   to a QA folder outside the repo, remove a page-level nested import a template already declares, run
   `jay-stack-cli sync`, then `jay-stack-cli dev`; also leave one unused `plugin=` import on a page
   (SSR check for Q4b); the page renders the nested component with no compile
   or SSR error. Record per the workspace evidence rules.

## Scope Pre-mortem

- **Path re-base wrong on Windows / with `../..`** → tests use `path.posix` output; a depth-3 fixture with
  sibling folders covers `../`.
- **Prettify reflows the inserted script** → DL#208 protection; test 2-last.
- **Plugin import carried into a project without that plugin** → compile fails with a clear "plugin not
  found" message; that is correct (the template needs it). Not sync's job to install.
- **Two templates import the same plugin contract with different props bodies** → same identity, first
  wins, props of the second are dropped silently. ⚠️ Accepted for v1; add to the conflict check if seen.
- **Hidden coupling: validate behaviour changes** → only recursion now sees deeper; covered by the
  regression test. Drift checks are untouched; existing validate fixtures must stay green (`yarn confirm`).
- **Agent-kit copies in examples** (`examples/*/agent-kit/…`) are generated from the template; regenerate
  them, do not hand-edit.

## Implementation Plan

- **Phase 0 — fixture fix.** `header-cart.jay-html` body → `size: small`; test 1 assertion → `'size:
small'`. Tests stay red for the right reason.
- **Phase 1 — context.** `buildMaterialiseContext` + `collectHeadImports` in `materialise-context.ts`;
  keep `buildMaterialiseOptions` as a thin wrapper returning `.options` until callers move, then remove it.
  Repro test 3 (nested region flattened) green. Tests 1, 2 and 4 need `mergeHeadImports` and stay red.
- **Phase 2 — head merge.** `mergeHeadImports` in `run-sync.ts`, warnings in `SyncPageResult` and
  `runSync`. Repro tests 1, 2, 4 green (test 5, the no-duplicate guard, stays green throughout); new
  tests from Verification 2.
- **Phase 3 — validate.** `checkRegionRecursion` (`validate.ts:1723`) switches to the context's options;
  suggestion hint; cycle regression test. Drift checks unchanged.
- **Phase 4 — feedback loop (jay-feedback).** Agent-kit: rewrite
  `design-system-guide.md:259-263` — "Declare the nested element's import in the template `<head>`;
  `jay-stack sync` carries it into each page that flattens this element." Also update DL#196-derived
  wording in `materialise-context.ts:23-28`. Validation: no new rule — the compiler error already catches
  the mistake deterministically; the hint points at the fix. Regenerate example agent-kit copies.
- **Phase 5 — docs + CHANGELOG.** `stack-cli/CHANGELOG.md` under `## Unreleased`:
  "**Fix (DL#289):** `jay-stack sync` adds the headless imports a flattened template declares (plugin and
  local components, paths re-based) and flattens nested design-system regions the page did not declare.
  A page no longer fails to compile with `<jay:X> does not match any imported headless contract` after
  sync." Mark DL#196 index line with the reversal (already added in this log's commit). Live check.

**Online dev machine impact:** none beyond a release. Online projects run the same `jay-stack-cli`; an
editor that runs `sync` after dropping a component gets a compiling page once the new stack-cli version is
installed there. Pages that already hand-copied the imports are unaffected (dedupe). No config, no new
command.

## Examples

Template `components/header/header.jay-html` head:

```html
<script
  type="application/jay-headless"
  contract="../logo/logo.jay-contract"
  template="../logo/logo.jay-html"
></script>
<script type="application/jay-headless" plugin="@acme/cart" contract="cart-indicator">
  size: small
</script>
```

Page head after `jay-stack sync` (page in the project root, header region declared):

```html
<script
  type="application/jay-headless"
  contract="./components/header/header.jay-contract"
  template="./components/header/header.jay-html"
></script>
<script
  type="application/jay-headless"
  contract="./components/logo/logo.jay-contract"
  template="./components/logo/logo.jay-html"
></script>
<script type="application/jay-headless" plugin="@acme/cart" contract="cart-indicator">
  size: small
</script>
```

## Trade-offs

- **No removal** keeps sync simple and never deletes author content, at the cost of stale imports after a
  template drops a component.
- **Global namespace** forces `as=` on real conflicts instead of silently scoping — explicit, matches the
  compiler.
- **Context state in a closure** keeps the engine API frozen but relies on load-before-recurse order in
  `fillRegions`; a test pins it, and a comment at `materialise.ts:206` will name the dependency.

## Review history

- **Round 1 (independent review): READY, 5 non-blocking findings, all folded in** — phase gates fixed
  (Phase 1 greens only test 3); drift-check item dropped, recursion switch kept; page-side plugin identity
  read from raw head attributes; page-without-`template=` vs template-with-`template=` decided and tested;
  unused plugin import added to the live check. Claims the reviewer probed marked ✅.

## Implementation Results

Commits (branch `header_drop_error`): `ea7612cf7` phase 0 fixture, `8dd24ee39` phase 1 context, `147934eb4`
phase 2 head merge, `dcee8b00c` phase 3 validate, `8c5dca293` phase 4 agent-kit, `c540ee044` changelog.

**Tests.** stack-cli 383/383 (20 files). The 5 repro tests are green per the phase mapping: after Phase 0,
4 red + guard green; after Phase 1 test 3 green; after Phase 2 all 5 green. New: 8 in `run-sync.test.ts`
(Verification 2 items), 2 in `materialise-context.test.ts` (plugin `as=` dedupe, differing props warning),
2 in `validate.test.ts` (cycle through a template-only import, sync hint). The cycle test was checked red by
temporarily disabling map growth. `yarn confirm` at the jay root: exit 0, 6631 tests passed, 11 skipped,
0 failed.

**Deviations / clarifications.**

1. `buildMaterialiseContext(pageDir, pageHtml, readFile, extra)` takes the **raw page HTML** instead of
   the parsed `JayHtmlSourceFile`: page identities **and** page tags come from `collectHeadImports` over the
   raw head (implemented as `readHeadImports`), the same reader as templates. Both callers already hold it
   (`syncPageContent` rawPage, `checkRegionRecursion` pageHtml). `jayHtml.headlessImports` is no longer
   read by the context.
2. Conflict check runs **before** the map grows, so a template's `template=` fills the map only when its
   identity matches the page's (or an earlier carried) import. Code comment in `collect`; tested ("tag
   conflict … not flatten through the conflicting template import": page `badge` from A without
   `template=`, template `badge` from B with `template=` → error, region not flattened, import not added).
   This test also covers the Verification 2 conflict item.
3. Same plugin contract with **different props bodies**: a warning through the decision-5 channel
   (`<jay:X> is imported by <b> and <a> with different props; the page keeps the props from <a>`), first
   still wins. Replaces the pre-mortem's "dropped silently".
4. `mergeHeadImports` does not re-read page tags from `html`: the context already skips every tag the page
   head declares (same raw page), so the merge only inserts. Same behaviour, one reader.
5. Carried YAML bodies are written dedented, flush-left (as the template wrote them), not indented like
   the attributes; `prettifyHtml` keeps them as-is (DL#208).
6. `buildMaterialiseOptions` was removed in Phase 1 (callers moved at once) instead of kept as a wrapper,
   so the `checkRegionRecursion` switch landed in Phase 1; Phase 3 added its regression test and the hint.
7. The hint is attached to client-generate errors containing `does not match any imported headless
contract` on pages with a `template=` import (both the full and `compileOnly` paths). Text: "Run
   `jay-stack sync` to add the headless imports its templates declare."
8. `stack-cli` gained a `change-case` dependency (same version as the compiler) for `paramCase`, so tag
   names match the compiler's. `yarn.lock` updated.
9. Example agent-kit copies were regenerated by copying the template file (what `ensureAgentKitDocs`
   does), not by running `jay-stack agent-kit`, which would also re-materialize unrelated contracts.

**Claims falsified:** none. Q4 (unused keyless import harmless) holds for a local import (test); the
plugin-import SSR half stays for the live check.

### Code review round 1 follow-ups (2026-12-28)

Non-blocking findings from the first independent review, each with a red test first:

1. **Keyed page imports with `template=` seed the template map again** (behaviour change vs `main`,
   now restored). The page loop maps every `template=` import, keyed or not; a keyed import is still
   not registered as a page-side inline tag. Test: `materialise-context.test.ts` "should resolve the
   template of a keyed page import with template=".
2. **Deviation — an unreadable local contract on the page itself is now an error.** Before DL#289 the
   page's imports came from the already-parsed page, so sync never read contracts; now
   `readContractTag` reads them and reports `cannot read contract … imported by the page`. Kept: the
   page would not compile with that import anyway, and a silent skip would hide a tag the conflict
   check needs. Test: "should report a page's own local contract that cannot be read".
3. **Carried attribute values are escaped** (`&`, `<`, `"`), so a value holding a literal entity
   round-trips through the parser. Test: `run-sync.test.ts` "renderImport — attribute escaping".
4. **Re-based paths into a dot-folder** (`.hidden/x`) now get the `./` prefix (the check is `./` or
   `../`, not a leading `.`). Test: "should prefix a re-based path into a dot-folder with ./".

Tests after the follow-ups: stack-cli 387/387, compiler-inline-composition 102/102.

### Live QA results (2026-12-28)

Verification 4 on a QA project outside the repo (a header design-system template whose head imports a
local logo contract with `template=` and a local plugin contract; a page importing only the header with
`template=`; a second page with one unused `plugin=` import). Red = `main` build (9966ccf93), green =
this branch build (d9234722b). Each run: fresh copy, `jay-stack-cli sync`, `validate`, `dev`.

| Scenario       | Result                                                                                                                                                                                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Red (main)     | `sync` exit 0; `validate` fails with `<jay:logo>` and `<jay:test-widget> does not match any imported headless contract or headful component`; page head gained no import; dev server serves the header broken (nested parts render `undefined`, `+1` does nothing)                                                                    |
| Green (branch) | page head gained the logo import (path re-based, `template=` kept) and the plugin import verbatim; `validate` passes for the page; header renders (logo, title, widget), `elementFromPoint` 5/5 inside the header, real click on `+1` goes 0 to 1; the page with the unused `plugin=` import returns 200 with no error in the dev log |
| Idempotent     | second `sync -v` reports both files already in sync; page sha1 and mtime unchanged                                                                                                                                                                                                                                                    |

Note: on `main` the plain dev server does not stop with a compile error for this page shape (it renders
the unresolved tags as `undefined`); the compile error shows in `validate`, in the dev-server startup
validation log, and in the component-board path that first reported the bug.

### Addendum — who runs `sync`, and what removal leaves behind (2026-12-28, PR review)

Scope Pre-mortem gap, found in review: the log talked about `sync` without naming its callers. `sync`
is not limited to one generated page. Every caller now gets carried imports:

- `jay-stack sync <page>` / `jay-stack sync --all`, run by a developer or by an agent. The designer
  agent-kit (`design-system-guide.md`, `contracts-and-plugins.md`, `cli-commands.md`) tells agents to
  link a template with `template=` and run `jay-stack sync`.
- Tools that run `jay-stack sync --all` after bringing in new design-system sources. Those runs now add
  imports to **every** page that embeds a template with nested imports. These are additions only, and
  only for tags that would otherwise fail to compile, so a second run adds nothing.
- `validate` does not run sync, but it shares the growing map for `checkRegionRecursion` (§3).

Two consequences for those callers:

1. **Unrequested page diffs.** After a `sync --all`, pages can gain head imports their authors did not
   write. This is the intended fix: without them those pages would fail to compile.
2. **A batch sync can now stop on a page.** A tag conflict (same tag, different source) or an unreadable
   local contract that the page imports is now a sync error, where sync used to carry on. Such a page
   would fail to compile anyway, but a tool that judges `sync --all` by its exit code will now see the
   failure at the sync step instead of at validate.

**Removal (decision 6, restated for review).** Sync only adds imports. When a nested component leaves a
template, or an agent removes a design-system element (its `<jay:X>` region and its `template=` import)
from a page, the imports that sync carried in for it stay in the page head. ✅ They are harmless: an unused
keyless local import compiles clean (review probe), and an unused `plugin=` import renders at SSR with no
error (Live QA results above). They are clutter, not breakage. Cleaning them up needs to know which
imports sync added, which this log chose not to track. If that becomes necessary, it is a follow-up:
either a `validate` warning for headless imports that no `<jay:X>` in the page uses (safe, the author
decides), or sync tracking which imports it added so it can remove them.
