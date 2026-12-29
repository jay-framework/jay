# 300 - page data in inline scripts

**Status: [Implemented]** — 2026-12-29. Q1–Q4 approved by the user on 2026-12-29.

## Decisions for the Implementer (TL;DR)

1. **One helper, `inlineScriptJson(value)`**, in `packages/runtime/ssr-runtime/lib/escape.ts`, next to `escapeHtml` and `escapeAttr`. It is `JSON.stringify` plus escaping of `<`, U+2028 and U+2029 as `\uXXXX`.
2. **Every value written into an inline script goes through it**, whether or not it can hold user data. The rule for the five files in Design: no raw `JSON.stringify` inside a `<script>` template.
3. **`undefined` stays `undefined`.** `JSON.stringify(undefined)` returns no string, and an async property may resolve to `undefined`. The helper returns the text `undefined`.
4. **The dev slow-render cache is part of the fix.** It stores the slow ViewState in a `<script>` tag and reads up to the first `</script>`. Without it, the second request for a page still fails.
5. **No client change.** The browser decodes `\u003c` in a JS string and in the importmap JSON, so values arrive unchanged.
6. **Do not touch `asyncSwapScript`.** DL#299 (PR 295) rewrites it. See Merge order.

## Background

A server-rendered page carries its data to the client in an inline script. Production writes `await init(<slow>, <fast>, <carryForward>, <initData>)`; dev writes `const viewState = …;` and similar lines. All of them use `JSON.stringify`.

## Problem

`JSON.stringify` does not escape for HTML. The HTML parser ends a script at the first `</script`, even inside a string literal. The page script is then cut inside the value.

A second sequence breaks the page without `</script`: after `<!--<script>` the parser does not treat the next `</script>` as the end of the script.

Measured on 2026-12-29 at `003e4da99`:

| Where                                              | Value                                               | Result                                                            |
| -------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| Production page (`fetch-page-handler.ts:376-379`)  | `</script>` in the fast ViewState                   | ♻️ written unchanged (reproduction in the task brief)             |
| Production error page (`render-error-page.ts:218`) | the same in the error `message`                     | ✅ written unchanged (ran `renderErrorPage`)                      |
| Dev, SSR and client-only                           | `</script>` in slow, fast or carryForward           | ✅ 500: Vite cannot parse the page                                |
| Dev, SSR and client-only                           | `<!--<script>` in slow, fast or carryForward        | ✅ 500                                                            |
| Dev, SSR and client-only                           | `<!--` alone, or U+2028                             | ✅ works today                                                    |
| Dev, SSR, second request                           | `</script>` in the slow ViewState, generators fixed | ✅ 500: `slow-render-cache.ts:86-89` cuts the JSON at `</script>` |

The dev rows come from a temporary fixture opened in Chrome.

## Prior Art / Adjacent Mechanisms

| Mechanism                                     | Relation                                                                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `escapeJsonLd` (DL#213, `head-tags.ts:103`)   | Same technique for JSON-LD. Takes authored text, not a value, and lives above `ssr-runtime` in the package graph. See Q2.      |
| `asyncSwapScript` (DL#119, changed by DL#299) | Same obstacle, third place. DL#299 escapes `<` there with its own `replace`. The helper replaces it once both are merged.      |
| `escapeForGrammar` (DL#250)                   | Escapes string literals in generated modules. Those are files, not inline scripts. Unrelated.                                  |
| html-content (DL#242, DL#261)                 | Validates and projects trusted HTML. An html-content value may legitimately contain `</script>`, so rejecting it is no option. |
| Slow text values baked into jay-html (DL#242) | ✅ Already HTML-escaped (`escapeTextValue`, `slow-render-transform.ts:234`). The probe shows the slow text unchanged.          |

**Shared cause (DL#195):** DL#213 and DL#299 each fixed this for one script. The obstacle is that no function exists for "a value inside an inline script", so each site calls `JSON.stringify`. This log adds that function.

## Questions and Answers

**Q1. Validation, documentation or framework code?**
A: Fix it in framework code (approved).

Proposal: framework code. The values arrive at request time, so `jay-stack validate` cannot see them. A guide would ask every plugin author to escape data that the framework writes.

**Q2. Should `escapeJsonLd` use the same helper?**
A: Leave `escapeJsonLd` as it is (approved).

Proposal: no, leave it. It receives JSON text written by an author, not a value. It also escapes `>` and `&`, by decision of DL#213, and the output is pinned by tests. Sharing would either change JSON-LD output or make every ViewState larger. It would also add a dependency from `stack-server-runtime` to `ssr-runtime`.

**Q3. Which characters?**
A: `<`, U+2028 and U+2029 (approved).

Proposal: `<`, U+2028 and U+2029. `<` starts every sequence that changes the parser's state inside a script (`</script`, `<!--`, `<script`), so escaping it is enough. `>` and `&` have no meaning there. U+2028 and U+2029 are legal in JS strings since ES2019, so they work today; escaping them costs nothing and covers older tools.

**Q4. Fix the dev slow-render cache here?**
A: Yes (approved).

Proposal: yes. Without it the page works once and then answers 500.

## Design

```ts
/**
 * A value as a literal for an inline `<script>`: JSON that cannot end the script or open a comment
 * in it (DL#300). `undefined` becomes the text `undefined`, so the result is not always JSON.
 */
export function inlineScriptJson(value: unknown): string;
```

```ts
// ❌ ends the script when bio contains </script>
write(`<script type="module">await init(${JSON.stringify(viewState)});</script>`);

// ✅ await init({"bio":"x\u003c/script>"});
write(`<script type="module">await init(${inlineScriptJson(viewState)});</script>`);
```

JSON has `<` only inside strings, so a replacement over the whole text is safe.

**Call sites**

| File                                                | Values                                                                                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `production-server/lib/serve/fetch-page-handler.ts` | `initArgs` (both forms), action seed, importmap                                                                                                      |
| `production-server/lib/serve/render-error-page.ts`  | `initArgs`, importmap                                                                                                                                |
| `stack-server-build/lib/generate-client-script.ts`  | `viewState`, `slowViewState`, `fastCarryForward`, `trackByMap`, plugin and project init data, promise outcomes, base URL, route pattern, source file |
| `stack-server-build/lib/generate-ssr-response.ts`   | `viewState`, `fastCarryForward`, `trackByMap`                                                                                                        |
| `stack-server-build/lib/slow-render-cache.ts`       | cache metadata (read back with `JSON.parse`, which decodes the escapes)                                                                              |

✅ Both packages already depend on `ssr-runtime`. `generate-client-script.ts:269` also contains `JSON.stringify`, but as browser code; it stays.

### One value, traced

Slow ViewState `{ bio: 'x</script>' }` in dev:

1. `SlowRenderCache.set` writes `{"slowViewState":{"bio":"x\u003c/script>"},…}` into the cache tag.
2. On the next request, `extractCacheMetadata` finds the real closing tag and `JSON.parse` returns `x</script>`.
3. `buildScriptFragments` and `generateHydrationScript` write the value escaped. Vite parses the page and moves the script to a module.
4. The browser evaluates the literal to `x</script>`, and hydration compares it with the server's text.

✅ A prototype of these changes gave 30 of 30 correct results: SSR and client-only, slow, fast and carryForward, five values, two requests each. Every page hydrated with unchanged text. The prototype was reverted.

### Left alone

| Place                                                                       | Reason                                                                                |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `ssr-runtime/lib/async-swap-script.ts`                                      | Belongs to DL#299 (PR 295)                                                            |
| `stack-server-runtime/lib/head-tags.ts`, JSON-LD                            | Already escaped; see Q2                                                               |
| `head-tags.ts` `serializeScripts`, other inline scripts                     | Code of the template author, opted in with `jay-script="allow"` (DL#149)              |
| `dev-server/lib/dev-server.ts:2015`, action seed                            | base64url and a MAC made by the server; `dev-server` does not depend on `ssr-runtime` |
| `fetch-page-handler.ts:394`, timing line                                    | Numbers and a fixed freshness word                                                    |
| `production-build/.../hydration-entry-gen.ts:105`, `trackByMap`             | Written to a module file, not into HTML                                               |
| `compiler-jay-html`: markdown, react, element targets, client projection    | Generated modules, not HTML                                                           |
| Paths, export and plugin names interpolated without JSON in the dev scripts | Project file names and `plugin.yaml` values, not page data                            |

## Verification Criteria

1. With `</script>`, `<!--`, `<!--<script>` and U+2028 in slow, fast and carryForward data, a dev page answers 200 on the first and the cached request, hydrates, and shows the same text, with SSR on and off.
2. Production pages (both `init` forms) and error pages: the script parsed the way a browser does it receives arguments equal to the originals.
3. Plugin and project init data, `trackByMap`, and resolved and rejected promise values survive in the same way.
4. A promise that resolves to `undefined` still gives `undefined`.
5. Existing fixtures do not change: a value without these characters is written as before.

## Scope Pre-mortem

| Gap                                                                        | Decision                                                                                                         |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| An async html-content value with `</script>`                               | DL#299                                                                                                           |
| Plugins that write their own inline scripts                                | ✅ None in `packages/plugins`. The helper is exported.                                                           |
| A `__proto__` key in a ViewState sets the prototype of that object literal | Existing behavior of a JS literal, limited to that object. Not changed.                                          |
| Name of a frozen page written unescaped into `<title>` and CSS (dev only)  | Not an inline script. ⚠️ Read in `generate-ssr-response.ts:340-351`, not run. Own follow-up.                     |
| Larger pages                                                               | Each `<` grows from 1 to 6 bytes before compression. Noticeable only for pages with much html-content. Accepted. |

## Implementation Plan

1. **Tests that fail first.**
   - `ssr-runtime/test/escape.test.ts`: the helper.
   - `production-server/test/fetch-page-handler.test.ts` and a new `render-error-page.test.ts`: parse the response as a browser does, run the script with a stub `init`, compare the arguments with `toEqual`.
   - `stack-server-build/test/`: client script (init data, `trackByMap`, promises) and slow-render cache (`set`, then `get`).
   - `dev-server/test/13b-inline-script-data`: one fixture in the three modes of `testFixture`.
2. **Helper and call sites.**
3. **Changelog and index.** `packages/jay-stack/stack-cli/CHANGELOG.md`, where fixes of the dev and production servers are recorded.
4. **Run** the suites and type checks of the four packages and `production-build`, then `yarn confirm:changed`.

**Merge order.** This branch and PR 295 both edit `generatePromiseReconstruction`; the conflict is small. Whichever merges second makes `asyncSwapScript` call `inlineScriptJson(html)`.

## Trade-offs

- **Escaping in place, not a `<script type="application/json">` block with `JSON.parse`.** A data block needs the same `<` escaping and changes the client entry as well. Revisit if: a strict CSP forbids inline module scripts.
- **All values, not only user data.** A few calls escape values that are safe already. In return, a reviewer needs no reasoning about where a value came from.

## Implementation Results

Implemented on 2026-12-29 as designed: `inlineScriptJson` in `ssr-runtime` and the call sites listed in Design.

**Tests.** The new tests failed before the change, each at the script or the cache tag that a value ended.

| Package                | Result                                 |
| ---------------------- | -------------------------------------- |
| `ssr-runtime`          | 45/45                                  |
| `production-server`    | 178/178                                |
| `stack-server-build`   | 76/76                                  |
| `stack-server-runtime` | 267/267                                |
| `production-build`     | 126/126                                |
| `dev-server`           | 990/992; see the note on the two below |

Type checks of the four changed packages pass.

The dev-server suite ran in an installed Chrome, because Playwright's Chromium was not on the machine. Two tests of `source-editing.test.ts` fail there with and without this change: they expect an empty console, and Chrome logs a 404 for `/favicon.ico`.

The smoke-test example (dev and production) passes 175/175 in Chrome when that favicon message is ignored, and 167/175 when it is not.

**Deviations**

1. The production tests are in one file, `production-server/test/inline-script-data.test.ts`, not split between `fetch-page-handler.test.ts` and a new `render-error-page.test.ts`. Both pages need the same browser-like parsing.
2. The production tests check the arguments of `init` in jsdom, not hydration in a browser. That was checked once by hand: a temporary project was built and served with `jay-stack-cli`. The page and its 404 page showed the text unchanged in Chrome, with no page errors.

**Claims falsified:** none.
