# 277 - html lang from the template

**Status: [Implemented]** — 2026-12-16 (see Implementation Results).

## Decisions for the Implementer (TL;DR)

1. **The parser reads `lang` from the template's `<html>`** into `JayHtmlHeadMeta.lang` (`TemplatePart[]`, like `title`). No new pipeline: `headMeta` already reaches every server path that renders a page.
2. **Four shells use it**: dev SSR, frozen page, production page, production error page. No `lang` → `lang="en"`, the current output.
3. **`servedHeadMeta` must copy `lang`**, otherwise the server never sees it: both the dev cache and the production manifest store its result.
4. **`{binding}` works as in `title`. An empty or unresolved binding falls back to `en`**: `resolveParts` leaves an unresolved binding as the literal `{locale}`, which must not be served as a language.
5. **A page without `<head>` is unchanged**: `headMeta` stays `undefined`, so its `lang` is not read. Validators read `if (ctx.head)` as "this page has a head".
6. **Out of scope:** `dir`, a site-wide default, the dev-only client-rendered shell, a validator rule for bad values.

## Background

A `.jay-html` page is a full HTML document. The server renders its body into `<div id="target">` and writes its own `<html>`/`<head>` shell. `title`, `meta` and `link` come from the template through `parseHeadMeta` (DL#148).

## Problem

The author's `lang` is silently dropped: `<html lang="he">` is served as `<html lang="en">`.

- ✅ `parseHeadMeta` (`compiler-jay-html/lib/jay-target/jay-html-parser.ts:1071`) reads only `<head>`; nothing reads the `<html>` attributes, and no framework code sets `lang` on the client.
- ✅ `lang="en"` is hard-coded in `stack-server-build/lib/generate-ssr-response.ts:287` (dev SSR), `:395` (frozen), `stack-server-build/lib/generate-client-script.ts:510` (client-rendered), `production-server/lib/serve/fetch-page-handler.ts:337` (production page), `production-server/lib/serve/render-error-page.ts:180` (production error page).

### Why it matters

- **Screen readers** load pronunciation rules from the page language. A Hebrew, Russian or French page declared as English can be read with English rules. WCAG 2.2 SC 3.1.1 Language of Page is **Level A**.
- **`lang="en"` on a Hebrew page is a wrong statement, not a missing one.** It also overrides a correct `Content-Language` header.
- **Browsers** use it for `hyphens: auto`, `:lang()`, quotation marks and font choice for some scripts.
- **The author gets no signal.** The source is correct, nothing warns, and no template or component API sets `lang` on `<html>`.
- **Our own scaffold shows the pattern**: `create-jay/templates/page.jay-html:1` is `<html lang="en">`. Changing it to another language has no effect.

### How many pages it affects

In this repository: **none today**. Of 614 `<html>` tags in `.jay-html` files, 3 have `lang`, all `en` (the create-jay template and its two fixtures). The bug affects sites built with Jay in other languages, and regional variants such as `en-GB`.

## Prior Art / Adjacent Mechanisms

| Mechanism                                | Where                                                                                             | Solves / constrains                                                                                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `headMeta` transport                     | `generate-ssr-response.ts:276`, `:384`; `fetch-page-handler.ts:213`; `render-error-page.ts:94` ✅ | Document metadata plus the view state, in all four shells. **Solves** the transport.                                                                              |
| `servedHeadMeta` (DL#244)                | `compiler-shared/lib/plugin-validators.ts:31` ✅                                                  | Lists the served fields one by one, so it **must** copy `lang`.                                                                                                   |
| `resolveParts`, `escapeAttr`             | `stack-server-runtime/lib/head-tags.ts` ✅                                                        | Resolve bindings and escape attributes for head tags. **Reused**: the helper lives in the same file.                                                              |
| Component `headTags` (DL#127)            | `stack-server-runtime/lib/head-tags.ts` ✅                                                        | Tags inside `<head>`; cannot set attributes on `<html>`.                                                                                                          |
| DL#147 "What's NOT statically checkable" | DL#147 ✅                                                                                         | Says `<html lang>` is "outside jay-html scope (on the `<html>` element in the page shell)". True only while the shell ignores the template; this DL changes that. |
| DL#166 Out of Scope                      | DL#166 ✅                                                                                         | Deferred `<html lang>`. A lang rule makes no sense before this fix.                                                                                               |

**Null hypothesis.** No existing API can set it, so one field is needed. It goes on the object that already travels to every shell: no new syntax, config or runtime facility.

## Questions and Answers

**Q1. Should `lang="{locale}"` work?**
A: Yes. It reuses the code `title` uses, and a site that serves several languages from one template needs it.

**Q2. A site-wide default (`site.lang` in `.jay`)?**
A: Not here. It is new config surface. Follow-up if asked for.

**Q3. `dir="rtl"`?**
A: Not here. An author can set `dir` on an element in the body today; the page language has no such workaround.

**Q4. The client-rendered shell (`generateClientScript`)?**
A: Keep `en`. ✅ Only the dev server calls it (`dev-server.ts:1251`, SSR disabled; `:1394`, fallback after an SSR error). It drops `title` and all other head metadata too. Production never serves it.

**Q5. Empty or unresolved binding?**
A: `en`, as when `lang` is absent.

**Q6. Should a page without `lang` stop claiming `en`?**
A: Not here. It would change the output of every existing page and fail SC 3.1.1 on English sites that pass today.

## Design

```ts
// compiler-shared/lib/plugin-validators.ts, and its structural copy in stack-server-runtime/lib/head-tags.ts
export interface JayHtmlHeadMeta {
  /** `lang` of the template's `<html>` element (DL#277). */
  lang?: TemplatePart[];
  // title, meta, links …
}

// stack-server-runtime/lib/head-tags.ts
export function resolveHtmlLang(headMeta: JayHtmlHeadMeta | undefined, viewState?: object): string;
```

The shells write `<html lang="${resolveHtmlLang(headMeta, viewState)}">`.

```mermaid
flowchart LR
  T["page.jay-html: html lang=he"] --> P[parseHeadMeta] --> S[servedHeadMeta]
  S --> D["dev SSR / frozen"]
  S --> R["route manifest"] --> F["production page / error page"]
```

## Scope pre-mortem

| Not handled                                   | Decision                                                            |
| --------------------------------------------- | ------------------------------------------------------------------- |
| Client-rendered dev shell                     | Q4: keeps `en`                                                      |
| `dir`                                         | Q3: follow-up                                                       |
| Site-wide default                             | Q2: follow-up                                                       |
| A page with `<html lang>` and no `<head>`     | Keeps `en`; such a page has no title either                         |
| Invalid values (`lang="english"`)             | Served as written; validator rule, own DL                           |
| Other `<html>` attributes (`class`, `data-*`) | Still dropped, as today                                             |
| Language change after load                    | `lang` is resolved at render time, like `title`                     |
| Sites built before this change                | Their manifest has no `headMeta.lang` → `en`; a rebuild picks it up |

## Implementation Plan

1. **Failing tests** for the parser, `servedHeadMeta`, `resolveHtmlLang`, dev SSR, frozen, production page and error page (real build).
2. `lang` in both `JayHtmlHeadMeta` types, `parseHeadMeta`, `servedHeadMeta`.
3. `resolveHtmlLang` and the four shells.
4. Designer guide, changelogs.

## Examples

| Template                                                | Before  | After   |
| ------------------------------------------------------- | ------- | ------- |
| `<html lang="he">`                                      | ❌ `en` | ✅ `he` |
| `<html lang="{locale}">`, view state `{ locale: 'ru' }` | ❌ `en` | ✅ `ru` |
| `<html lang="{locale}">`, no `locale`                   | `en`    | `en`    |
| `<html>`                                                | `en`    | `en`    |

## Trade-offs

- **`lang` sits in "head" metadata though `<html>` is not in `<head>`.** A separate field would need its own plumbing through the parser, build, manifest and servers for one string.
- **The default stays `en`**, so a non-English page that sets no `lang` is still wrong. Its author can now fix it.

## Verification Criteria

1. `lang` from the template appears in dev SSR, frozen, production page and production error page.
2. The output of pages without `lang` does not change.
3. New tests fail before the change and pass after; existing tests in the touched packages stay green.

---

## Implementation Results

- `lang` in both `JayHtmlHeadMeta` types, `parseHeadMeta` and `servedHeadMeta`; `resolveHtmlLang` in `stack-server-runtime/lib/head-tags.ts`; used by the dev SSR, frozen, production page and production error page shells.
- Docs: "Page language" in `designer/jay-html-template-syntax.md`; changelogs of `stack-cli`, `compiler-jay-html`, `compiler-shared`.

### Tests

- Red before the change: parser (2), `servedHeadMeta` (1), `resolveHtmlLang` (5), `fetchPageRequest` (2), a real production build served over HTTP (page and 404 page), dev SSR + frozen (1, checked by putting `lang="en"` back into the built shells).
- Green, full suites: compiler-shared 137, compiler-jay-html 945, stack-server-runtime 267, stack-server-build 64, production-server 165, production-build 125, stack-cli 334, create-jay 14, a11y-validator 447, seo-validator 113, design-system-validator 437. No existing expectation changed.
- `dev-server`: the new test, `error-pages.test.ts` (5) and the `1a`/`12a` hydration fixtures (28) pass. The full suite was not run to the end: existing tests such as "should handle a simple jay-html file without code" time out on this machine because `viteServer.close()` hangs after an SSR request. They time out without this change too.
- Type check of the touched packages: clean except `stack-server-runtime/test/error-view-state.test.ts(141,52)`, which already fails on `main`.

### Deviations from the design

None. The new dev test does not await `viteServer.close()`, because of the hang above.

### Manual check with VoiceOver

Two pages with the same text, served by the Jay dev server and differing only in `lang`, read by a person with VoiceOver on macOS (2026-12-17):

| Page text | `lang="en"` (what the old shell served) | Correct `lang`          |
| --------- | --------------------------------------- | ----------------------- |
| French    | Clearly mispronounced                   | `fr`: read correctly    |
| Russian   | Read correctly                          | `ru`: no audible change |

This narrows "Why it matters": with VoiceOver the bug was audible for French, not for Russian. A likely reason is that Cyrillic text identifies itself while Latin-script text does not; this was not verified. Hebrew, other Latin-script languages and other screen readers (NVDA, JAWS) were not tested.

The same check showed Q4 in practice: when SSR fails in dev (here, a wrong `tsconfig.json` path), the client-rendered fallback serves `lang="en"` and the default title.

### Review follow-ups (2026-12-20)

1. **Head bindings are validated.** A typo such as `lang="{lcoale}"` fell back to `en` silently. `parseJayFile` now resolves every `{binding}` in `<html lang>`, `<title>`, `<meta content>` and `<link href>` against the page's ViewState type with `Variables.resolveAccessor`, the same check body bindings get. An unknown field is a compile error, prefixed with the tag: `<html lang>: the data field [lcoale] not found in Jay data`. One message per binding (`resolveAccessor` reports once per missing segment). This also covers `title`/`meta`/`link`, which had the same silent gap before this DL.
   - ✅ Pre-rendered pages keep `{binding}` in `<head>` and are parsed with the full contract (`examples/jay-stack/fake-shop/build/dev/pre-rendered/products/[slug]/page_21b61f3c.jay-html`), so slow fields resolve.
   - ✅ `jay-stack validate` on all four `examples/jay-stack/*` sites: no errors.
   - Four existing parser tests bound to fields their inline `data:` did not declare; their `data:` now declares them.
2. **Duplicate head-tag code removed.** `stack-server-build/lib/generate-ssr-response.ts` had its own copy of `getByPath`/`resolveParts`/`headMetaToHeadTags`, identical to `stack-server-runtime/lib/head-tags.ts` (✅ `diff`). It now imports the runtime one, so a new head field has one place to land. The explicit re-export in `stack-server-build/lib/index.ts` is dropped; `export * from '@jay-framework/stack-server-runtime'` still exports the name.
3. **Dev test awaits `viteServer.close()`**, like the rest of the file. The hang did not reproduce here: the full `dev-server` suite passes (845/845).
4. Moved the misplaced `// DL#257` comment in `production-server/test/fetch-page-handler.test.ts` back above its `describe`.

Tests: compiler-jay-html 948 (+3 new), compiler-shared 137, stack-server-runtime 267, stack-server-build 64, production-server 165, production-build 125, stack-cli 339, dev-server 845, seo-validator 113, a11y-validator 447, design-system-validator 437 — all passing.

Claims falsified: none. Deviation from the design: TL;DR 4 ("an unresolved binding falls back to `en`") still holds at runtime, but a binding to a field the ViewState type lacks is now rejected at compile time.
