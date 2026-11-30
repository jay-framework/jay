# 250 — a11y focus rules: per-run CSS cache

**Status:** [Design]
**Owner packages:** `packages/plugins/a11y-validator` only
**Follows:** Design Log #244 (keyboard focus, `inert` and dialogs) — a performance follow-up; no rule behaviour changes.

## Decisions for the Implementer (TL;DR)

1. **Output must not change.** Every finding (message, suggestion, order, severity) stays byte-identical. This is a pure refactor. The test plan below proves it.
2. **Cache flattened rules per CSS source, at module level in the plugin.** Key = `label` + `reportsLines` + SHA-1 of the source's `css` text. Value = `FlatRule[]`. The validator module is imported once per `jay-stack validate` run and called once per page, so module state lasts for one run (it lasts the whole process lifetime, which equals one run for the CLI).
3. **Compute `focusVisibleKeys` once per page** and pass it to both CSS rules.
4. **Memoize `lastCompound(selector)`** with a module-level `Map<string, Compound | undefined>`. Callers only read the result, never change it.
5. **No change to compiler-shared, stack-cli, or the plugin API.** No lifecycle hook is added (null hypothesis: module state is enough).
6. **Bound the caches** (LRU cap, e.g. 64 sources / 20,000 selectors) so a long-lived dev-server process cannot grow without bound.

## Background

DL #244 added CSS focus rules (`outline-without-focus-visible`, `outline-none-unconditional`). They parse every page's CSS with postcss and every selector with `postcss-selector-parser`. Sites usually link one shared stylesheet from every page, so the same text is parsed again on each page.

## Problem

Traced on this branch (base 90b0a48d):

- **Linked CSS is read and inlined per page by the compiler.** `jay-html-parser.ts:1161-1173` resolves `href`, reads the file, resolves `@import`s, and pushes `/* External CSS: <href> */\n<content>` into `cssParts`. Head `<style>` text is appended after it (`:1183-1189`). The result reaches the plugin as `ctx.css`.
- **The plugin splits it back per file.** `css-sources.ts:21-43` (`splitPageCss`) splits on the marker. Each slice is a `CssSource {label, css, reportsLines}`. Body `<style>` elements are added at `css-sources.ts:45-53`.
- **Every source is re-parsed on every page.** `focus-rules.ts:54` → `flattenAll` (`flat-rules.ts:34-36`) → `postcss.parse` (`flat-rules.ts:25`) plus nesting resolution (`:38-68`).
- **`focusVisibleKeys` runs twice per page**: `focus-rules.ts:258` and `:302`, each a full pass over the rules (`:233-245`).
- **`lastCompound` re-parses selectors.** It calls `selectorParser().astSync` on each call (`selectors.ts:7-16`). Each selector is parsed up to 4 times per page: twice in `focusVisibleKeys`, and once each at `:263` and `:308`.
- **How plugins are called.** `stack-cli/lib/validate.ts:1938-2058` (`runPluginValidators`) loads each validator handler once (`loadPluginToolsHandler`, `:1893-1909`, a dynamic `import()`). Then it calls `validatorFn(ctx)` once per parsed file (`:1964-2022`). `JayHtmlValidatorFn` (`compiler-shared/lib/plugin-validators.ts:56-58`) is a plain per-page function. There is no run start/end hook and no shared run context. The `ctx` fields are listed at `:27-54`. `ctx.css` holds the content but not the resolved file path.

### Measurement (null hypothesis: does this matter?)

A benchmark bundled the real `focus-rules.ts` / `lib/css/*` with esbuild. It used a synthetic 98 KB stylesheet (2,370 flat rules, with nesting, `@media` and focus rules) linked from 200 pages. The body was empty, so only CSS cost was measured. Node 22, M-series Mac, two runs:

| Measure                                       | 200 pages     | Per page |
| --------------------------------------------- | ------------- | -------- |
| `checkFocusAndDialogs` total                  | 1,880–1,930 ms | ~9.5 ms  |
| of which `flattenAll(collectCssSources)`      | ~1,230 ms     | ~6.2 ms  |
| of which selector work (`lastCompound` etc.)  | ~650–700 ms   | ~3.4 ms  |
| SHA-1 of 100 KB × 200 (cache-key cost)        | ~9 ms         | ~0.05 ms |

With the cache, the expected total is about 10 ms (one flatten and one selector pass) plus about 9 ms of hashing plus about 200 Map lookups per page. That is roughly **50–100× less** for this workload: about 2 s saved on a 200-page run, growing linearly. For 20 pages with 20 KB of CSS, the cost is about 40 ms today, so it is not worth optimising. **The verdict is modest but real.** It matters for large sites and for repeated `validate` runs in agent loops. The change is local and small, so it is worth doing.

## Prior Art / Adjacent Mechanisms

| What | Where | Relevance |
| ---- | ----- | --------- |
| Plugin handler module loaded once per run | `validate.ts:1893-1909` | Module scope = run scope; it makes a cache possible without API change |
| Project-level validators (DL #232) | `plugin-validators.ts:61-85`, `validate.ts:2060+` | Run once per project; not a fit (they get no parsed pages) |
| `CssSource` split | `css-sources.ts:17-43` | Natural cache unit; already carries the label used in findings |

## Q&A

- **Why key by content hash, not resolved file path?** The plugin never sees the path. `ctx` has only the `href` label, and the same `href` (`../styles/a.css`) can point at different files from different page folders. Content plus label is exact, because `FlatRule.source` is used only for `label`/`reportsLines` in `locationPrefix` (`css-sources.ts:56-60`). Adding the path would mean an API change for no gain.
- **Why include the label in the key?** Cached `FlatRule`s hold a `source` reference, and findings print `source.label`. Two pages linking the same content under different hrefs must report their own href.
- **Is sharing `FlatRule[]` across pages safe?** Yes. Nothing in `focus-rules.ts` changes rules or declarations (`lastDeclaration` copies before `reverse`, `flat-rules.ts:84`). The implementation should `Object.freeze` the arrays in tests to enforce this.
- **Dev server / watch mode?** Content-keyed entries can never be stale. The LRU cap bounds memory.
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
export function lastCompound(selector: string) { return compoundCache.getOrCompute(selector, () => parseLastCompound(selector)); }

// lib/validators/focus-rules.ts
const rules = flattenAll(collectCssSources(ctx));
const replacements = focusVisibleKeys(rules);
checkOutlineWithoutFocusVisible(rules, replacements, report);
checkOutlineNoneUnconditional(rules, replacements, report);
```

- `BoundedCache` is a tiny insertion-order LRU on `Map` (in `lib/css/bounded-cache.ts`), with no new dependency.
- `parseInlineStyle` keeps going through `flattenRules`. Inline styles are small and the label `inline` is constant, so they cache too.
- `undefined` (an unparseable selector) is cached as a value. Use `has()` so it is not computed again.

## Implementation Plan

1. Add `bounded-cache.ts` and unit-test it (hit, miss, eviction order, caching an `undefined` value).
2. Memoize `flattenRules` (key as above).
3. Memoize `lastCompound`.
4. Hoist `focusVisibleKeys` in `checkFocusAndDialogs`, and pass it as a parameter.
5. Add the benchmark script as a vitest `bench` or a skipped perf test (it is not part of CI).
6. CHANGELOG entry under `## Unreleased` ("perf: cache parsed CSS across pages"). Do not bump the version.

## Examples

200 pages link `styles/site.css`. Page 1 parses it (about 6 ms) and stores it under `../styles/site.css|true|<sha1>`. Pages 2–200 hash the slice (about 0.05 ms) and reuse the rules. A page whose last linked file is followed by a head `<style>` gets the label `… + head style`. That is a separate key, so it is parsed for that page and gives the same findings as today.

## Trade-offs

- **Hidden module state.** It is acceptable because it is keyed by content and has no effect on results. The cost is that tests need a `resetCachesForTests()` export.
- **Memory.** Up to 64 flattened sheets is a few MB at worst, and the cap bounds it.
- **Sources with a head style appended** miss the cache when head styles differ. This is rare. Fixing it would need a parser boundary marker (a compiler change), which is not worth it now.

## Verification Criteria / Test Plan (output unchanged)

1. **Existing suite green, unchanged:** all `packages/plugins/a11y-validator/test` focus-rule tests from DL #244 pass with no edits to expected values.
2. **Golden equivalence test:** for a fixture set (the DL #244 fixtures, plus a multi-page set where 3 pages share one linked file, one adds a head style, and one links the same content under a different href), run `checkFocusAndDialogs` with caches cleared before each page and with warm caches across pages. Assert deep-equal findings, in the same order.
3. **Label isolation test:** the same content under two hrefs → each finding prints its own href.
4. **Mutation guard:** freeze cached arrays in the test, then run all rules, and expect no throw.
5. **Cache-effect test:** spy on `postcss.parse`, run 3 pages sharing a sheet, and assert it is called once for that source.
6. **Benchmark (manual):** 200 × 100 KB drops from about 1.9 s to under 100 ms. Record the result in Implementation Results.
7. `yarn confirm` is green.

**Agent feedback loop:** neither. This is an internal performance change, with nothing for agents to learn and no new mistake to catch.

## Open Questions

1. Is the LRU cap needed? Plugins are loaded once per CLI process, but the dev server might call validators from a long-lived process. Default: keep the cap.
2. Should this wait until #244 / PR #220 merges, then be rebased onto main? Until then it is stacked on `ai-web-mistakes/01-focus-inert`, which is still being edited.
