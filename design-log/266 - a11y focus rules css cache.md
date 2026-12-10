# 266 — a11y focus rules: per-run CSS cache

**Status:** [Design]
**Owner packages:** `packages/plugins/a11y-validator` only
**Follows:** Design Log #244 (keyboard focus, `inert` and dialogs) — a performance follow-up; no rule behaviour changes.
**Waits for:** PR #220 (DL #244) to merge. Until then this branch is stacked on `ai-web-mistakes/01-focus-inert`. All `file:line` citations are pinned to commit `fcfa9590` of that branch (merged here as `19d3071b`).

## Decisions for the Implementer (TL;DR)

1. **Output must not change.** Every finding (message, suggestion, order, severity) stays byte-identical. This is a pure refactor. The test plan below proves it.
2. **Cache flattened rules per CSS source, at module level in the plugin.** Key = `label` + `reportsLines` + SHA-1 of the source's `css` text. Value = `FlatRule[]`. The validator module is loaded by a dynamic `import()`, which Node caches for the life of the process. Three callers reach `validateJayFiles` (`validate.ts:2126`): `runValidate` (`run-validate.ts:16`, the `jay-stack validate` command, a new process each run), and `run-dev.ts:17` / `run-production.ts:89`, both through `surfaceValidationIssues` (`run-validate.ts:45-51`). `jay-stack dev` validates **once, at startup** (`run-dev.ts:13-18`), not on each edit. So the benefit is **within one validation run only** (pages 2..N reuse page 1's work); nothing is reused across edits or across `validate` runs. Entries are keyed by content, so they are never stale.
3. **Compute both `:focus-visible` key sets once per page, in one pass.** Today three passes run per page (see Problem). A single `focusVisibleKeySets(rules)` returns `{ visible, any }` and is passed to both CSS rules.
4. **Memoize per selector, not per page:** `lastCompound(selector)` and the key it yields, `lastCompoundKey(selector, removedPseudo)` (wraps `compoundKey`, `selectors.ts:54-61`, whose `String(n)` + sort would otherwise run on every page). Callers only read the returned `Compound` node arrays; they never change them (enforced by a freeze test).
5. **No change to compiler-shared, stack-cli, or the plugin API.** No lifecycle hook is added (null hypothesis: module state is enough).
6. **Bound the caches** (LRU cap, e.g. 64 sources / 20,000 selectors) purely as a **memory bound**: the module stays loaded in the long-lived dev/production server process after the startup run, and the cap keeps what it retains small. It is not there to support re-validation (there is none).
7. **Inline styles bypass the cache.** `parseInlineStyle` (`flat-rules.ts:88-91`) calls the uncached `parseAndFlatten` directly. Many distinct `style=""` values would otherwise evict the shared sheets from the 64-entry cache; inline styles are tiny, so parsing them is cheap.

## Background

DL #244 added CSS focus rules (`outline-without-focus-visible`, `outline-none-unconditional`). They parse every page's CSS with postcss and every selector with `postcss-selector-parser`. Sites usually link one shared stylesheet from every page, so the same text is parsed again on each page.

## Problem

Traced at `fcfa9590`:

- **Linked CSS is read and inlined per page by the compiler.** `jay-html-parser.ts:1161-1173` resolves `href`, reads the file, resolves `@import`s, and pushes `/* External CSS: <href> */\n<content>` into `cssParts`. Head `<style>` text is appended after it (`:1183-1189`). The result reaches the plugin as `ctx.css`.
- **The plugin splits it back per file.** `css-sources.ts:21-43` (`splitPageCss`) splits on the marker. Each slice is a `CssSource {label, css, reportsLines}`. Body `<style>` elements are added at `css-sources.ts:45-53`.
- **Every source is re-parsed on every page.** `focus-rules.ts:54` → `flattenAll` (`flat-rules.ts:34-36`) → `postcss.parse` (`flat-rules.ts:25`) plus nesting resolution (`:38+`). Unparseable CSS returns `[]` (`flat-rules.ts:26-28`).
- **Three key-set passes per page.** `focusVisibleKeys` (`focus-rules.ts:246-248`) and `anyFocusVisibleKeys` (`:251-253`) both wrap `focusVisibleKeysWhere` (`:255-270`), a full pass over the rules. `checkOutlineWithoutFocusVisible` calls both (`:283-284`); `checkOutlineNoneUnconditional` calls `focusVisibleKeys` again (`:342`).
- **`lastCompound` re-parses selectors.** It calls `selectorParser().astSync` on each call (`selectors.ts:7-16`). Per page, a selector is parsed up to **5 times**: once in `anyFocusVisibleKeys` (every rule), twice in `focusVisibleKeys` (rules with a visible indicator), and once in each check's main loop (`:289`, `:348`, only for rules that remove the outline).
- **How plugins are called.** `stack-cli/lib/validate.ts:1940-2059` (`runPluginValidators`) loads each validator handler via `loadPluginToolsHandler` (`:1895+`, a dynamic `import()` at `:1907`/`:1911`). Then it calls `validatorFn(ctx)` once per parsed file (`:2027`). `JayHtmlValidatorFn` (`compiler-shared/lib/plugin-validators.ts:56-58`) is a plain per-page function. There is no run start/end hook and no shared run context. The `ctx` fields are listed at `:27-54`. `ctx.css` holds the content but not the resolved file path.

### Measurement (null hypothesis: does this matter?)

A benchmark bundled the real `focus-rules.ts` / `lib/css/*` at `fcfa9590` with esbuild. The body was empty, so only CSS cost was measured. Node 22, M-series Mac, two runs, 200 pages each:

| Workload                                                                 | Measure                                        | 200 pages      | Per page |
| ------------------------------------------------------------------------ | ---------------------------------------------- | -------------- | -------- |
| Synthetic 98 KB sheet (2,370 flat rules, nesting, `@media`, focus rules) | `checkFocusAndDialogs` total                   | 3,340–3,490 ms | ~17 ms   |
|                                                                          | of which `flattenAll(collectCssSources)`       | 1,510–1,820 ms | ~8 ms    |
|                                                                          | of which selector work (3 key passes + checks) | 1,510–1,980 ms | ~9 ms    |
| Real: `examples/jay/todo/lib/todo.css` (7 KB, 54 rules)                  | `checkFocusAndDialogs` total                   | ~108 ms        | ~0.54 ms |
|                                                                          | of which flatten                               | ~60 ms         | ~0.3 ms  |
| SHA-1 of 100 KB × 200 (cache-key cost)                                   |                                                | ~9 ms          | ~0.05 ms |

Selector work almost tripled since the first measurement (650–700 ms at the earlier base), because #244's review added `anyFocusVisibleKeys`. With the cache and the single key pass, the expected total is about one flatten plus one selector pass (~17 ms) plus ~9 ms of hashing plus Map lookups: plus what still runs per page: a loop over all 2,370 rules with memoized lookups (no `String(n)`/sort, since `lastCompoundKey` is memoized too). That should be well under the 3.4 s today, but the per-page loop is not measured yet, so no fixed target is set; the result is measured before/after and recorded in Implementation Results. The real example site costs ~0.5 ms per page today, so for small sites the gain is negligible. **The verdict is modest but real.** It matters for large sites, within each run (a run on a 200-page site parses the shared sheet once instead of 200 times). There is no cross-run gain. The change is local and small, so it is worth doing.

## Prior Art / Adjacent Mechanisms

| What                                               | Where                                             | Relevance                                                                                                                                                                                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plugin handler module loaded by dynamic `import()` | `validate.ts:1895+` (`:1907`, `:1911`)            | Node caches the module for the process. Callers: `run-validate.ts:16` (`jay-stack validate`), and `run-dev.ts:17` / `run-production.ts:89` via `surfaceValidationIssues` (`run-validate.ts:45-51`), each validating once. Reuse is within one run; content keys keep it correct |
| Project-level validators (DL #232)                 | `plugin-validators.ts:61-85`, `validate.ts:2067+` | Run once per project; not a fit (they get no parsed pages)                                                                                                                                                                                                                      |
| `CssSource` split                                  | `css-sources.ts:17-43`                            | Natural cache unit; already carries the label used in findings                                                                                                                                                                                                                  |

## Q&A

- **Why key by content hash, not resolved file path?** The plugin never sees the path. `ctx` has only the `href` label, and the same `href` (`../styles/a.css`) can point at different files from different page folders. Content plus label is exact, because `FlatRule.source` is used only for `label`/`reportsLines` in `locationPrefix` (`css-sources.ts:56-60`). Adding the path would mean an API change for no gain.
- **Why include the label in the key?** Cached `FlatRule`s hold a `source` reference, and findings print `source.label`. Two pages linking the same content under different hrefs must report their own href.
- **Is sharing `FlatRule[]` across pages safe?** Yes. Nothing in `focus-rules.ts` changes rules or declarations (`lastDeclaration` copies before `reverse`, `flat-rules.ts:84`). The memoized `Compound` node arrays from `lastCompound` are also never changed: callers only use `.some`, iteration and `compoundKey` (`focus-rules.ts:278-336`, `selectors.ts`). The mutation-guard test freezes both the `FlatRule[]` arrays and every cached `Compound` array to enforce this.
- **Dev server / watch mode?** `jay-stack dev` validates once, at startup (`run-dev.ts:13-18`); edits do not re-run validation, so the cache gives no gain across edits. Its entries stay in memory for the life of the server process; the LRU cap only bounds that memory.
- **Why not a compiler-side cache (parser reads the file per page too)?** That is out of scope. The fs read and `@import` resolution are cheap next to postcss parsing, and the compiler is another owner.
- **Why not hash `ctx.css` as a whole?** Head styles and body styles differ per page, so per-source keys hit more often.

## Design

```ts
// lib/css/flat-rules.ts
const flatRulesCache = new BoundedCache<string, FlatRule[]>(64);
export function flattenRules(source: CssSource): FlatRule[] {
  return flatRulesCache.getOrCompute(cacheKeyOf(source), () => parseAndFlatten(source));
}
// cacheKeyOf = `${label}\0${reportsLines}\0${sha1(css)}`; parseAndFlatten = today's body.

// lib/css/selectors.ts
const compoundCache = new BoundedCache<string, Compound | undefined>(20_000);
export function lastCompound(selector: string) {
  return compoundCache.getOrCompute(selector, () => parseLastCompound(selector));
}
const compoundKeyCache = new BoundedCache<string, string | undefined>(20_000);
export function lastCompoundKey(selector: string, removedPseudo?: string) {
  return compoundKeyCache.getOrCompute(`${removedPseudo ?? ''}\0${selector}`, () => {
    const compound = lastCompound(selector);
    return compound && compoundKey(compound, removedPseudo);
  });
}
// focus-rules.ts call sites that do compoundKey(lastCompound(s), p) switch to lastCompoundKey(s, p).

// lib/validators/focus-rules.ts
const rules = flattenAll(collectCssSources(ctx));
const keySets = focusVisibleKeySets(rules); // one pass: { visible, any }
checkOutlineWithoutFocusVisible(rules, keySets, report); // uses visible + any
checkOutlineNoneUnconditional(rules, keySets.visible, report);

// focusVisibleKeySets replaces focusVisibleKeys / anyFocusVisibleKeys / focusVisibleKeysWhere:
// for each rule, for each selector with a :focus-visible last compound, add the key to `any`,
// and also to `visible` when hasVisibleIndicator(rule).
```

Selector parses per page drop from up to 5 per selector to at most 2 `lastCompound` calls (key pass + one check loop). With memoization each distinct selector is parsed and keyed **once per run** (until evicted).

- `BoundedCache` is a tiny insertion-order LRU on `Map` (in `lib/css/bounded-cache.ts`), with no new dependency.
- `parseInlineStyle` calls `parseAndFlatten` directly (TL;DR #7). Alternative rejected: a separate inline cache. It would add a third cache and reset path for a parse of a few bytes, and inline values repeat less than sheets.
- `undefined` (an unparseable selector) is cached as a value. Use `has()` so it is not computed again.

## Implementation Plan

0. Rebase/merge onto `main` after PR #220 merges; refresh every `file:line` citation in this log against the merged code.
1. Add `bounded-cache.ts` and unit-test it (hit, miss, eviction order, caching an `undefined` value).
2. Memoize `flattenRules` (key as above).
3. Memoize `lastCompound` and add memoized `lastCompoundKey`; route `parseInlineStyle` to the uncached `parseAndFlatten`.
4. Replace the three key-set helpers with one `focusVisibleKeySets` pass in `checkFocusAndDialogs`, and pass the sets as parameters.
5. Export `resetCachesForTests()` (clears the flat-rules, compound and compound-key caches) and call it in `beforeEach` of the focus-rule tests.
6. Add the benchmark script as a vitest `bench` or a skipped perf test (it is not part of CI).
7. CHANGELOG entry under `## Unreleased` ("perf: cache parsed CSS across pages"). Do not bump the version.

## Examples

200 pages link `styles/site.css`. Page 1 parses it (about 6 ms) and stores it under `../styles/site.css|true|<sha1>`. Pages 2–200 hash the slice (about 0.05 ms) and reuse the rules. A page whose last linked file is followed by a head `<style>` gets the label `… + head style`. That is a separate key, so it is parsed for that page and gives the same findings as today.

## Trade-offs

- **Hidden module state.** It is acceptable because it is keyed by content and has no effect on results. The cost is that tests need a `resetCachesForTests()` export.
- **Memory.** Up to 64 flattened sheets is a few MB at worst, and the cap bounds it. The selector cache's cap also bounds the selector syntax trees, which each cached `Compound` keeps alive through its `parent` links.
- **Sources with a head style appended** miss the cache when head styles differ. This is rare. Fixing it would need a parser boundary marker (a compiler change), which is not worth it now.

## Verification Criteria / Test Plan (output unchanged)

1. **Existing suite green, unchanged:** all `packages/plugins/a11y-validator/test` focus-rule tests from DL #244 pass with no edits to expected values.
2. **Golden equivalence test:** for a fixture set (the DL #244 fixtures, plus a multi-page set where 3 pages share one linked file, one adds a head style, and one links the same content under a different href), run `checkFocusAndDialogs` with caches cleared before each page and with warm caches across pages. Assert deep-equal findings, in the same order. Run the warm pass in **both page orders** (forward and reversed), so a cache entry filled by one page cannot leak into another page's findings.
3. **Label isolation test:** the same content under two hrefs → each finding prints its own href.
4. **Mutation guard:** freeze the cached `FlatRule[]` arrays, each `FlatRule` and its declarations, and every cached `Compound` array and its node objects. Do **not** follow the parser's `parent` links (freezing them would freeze the whole postcss/selector AST, which the parsers touch lazily and which is not what we guard). Then run all rules on all fixtures, and expect no throw and unchanged findings.
5. **Unparseable CSS:** a page with CSS that `postcss.parse` rejects gives no CSS findings; a second page with the same text hits the cached `[]` (parse count 1) and also gives none.
6. **Cache-effect test:** run 3 pages sharing a sheet and assert the parse count is 1 for that source. Also: 3 pages with different inline styles leave the cached sheet in place (count stays 1).
   **How parses are counted (#5, #6):** `vi.mock('postcss', async (importOriginal) => …)` returns `{ ...actual, default: { ...actual.default, parse: spy } }`, where `spy` is a `vi.fn` that calls through to the real `parse`. Wrapping only the named `parse` export would count zero calls, because `flat-rules.ts:1` calls `postcss.parse` on the default import. Tests count only the calls whose first argument equals the shared sheet's text, since inline styles reach the same `parse`. No injected parse function, so production code has no test-only parameter. `resetCachesForTests()` and `mockClear()` run in `beforeEach`.
7. **Benchmark (manual):** 200 × 98 KB measured before and after, with the result recorded in Implementation Results. No fixed target.
8. `yarn confirm` is green.

**Agent feedback loop:** neither. This is an internal performance change, with nothing for agents to learn and no new mistake to catch.

## Open Questions

None. Resolved in review round 2: benefit is per run only; inline styles are not cached; `compoundKey` is memoized per selector; parse counting uses `vi.mock('postcss')`. Resolved in review round 1: the LRU cap stays (validation runs inside a long-lived dev process), and the work waits for PR #220, then does Implementation Plan step 0.
