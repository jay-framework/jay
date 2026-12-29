# 296 — Server target reports all invalid bindings, not just the first

**Status:** [Implemented]
**Package:** `@jay-framework/compiler-jay-html` (server and markdown targets)
**Builds on:** Design Log #253 (server invalid binding validations), Design Log #193 (`$parent` tagged error)

## Decisions for the Implementer (TL;DR)

1. **Collect, don't throw.** Replace the DL#253/DL#193 throw (`ServerTargetValidationError` and subclasses, ✅ `lib/expressions/expression-compiler.ts:610-629`) with a per-file collector, `ServerValidations`, that the server parse choke points report into. On a failure the choke point reports the messages and returns a **placeholder** that makes every caller take its static branch. Rendering continues, so later invalid bindings are reported too.
2. **One collector per file, carried on the context.** `ServerContext` (✅ `jay-html-compiler-server.ts:76-96`) and `MarkdownContext` get `validations: ServerValidations`. Contexts are copied with `{ ...context, … }` (✅ e.g. `:175`, `:1067`), so the one object reaches every scope with no extra threading. Helpers that take only `variables` (`parseServerText`, ✅ `:1141`; `soleHtmlContentFragment`, ✅ `:1119`; `hasDynamicAttributeBindings`, ✅ `:1173`) get the collector as a parameter. Every caller passes the same `context.validations` — there is no second collector (decision 7).
3. **The choke points get a required last parameter `site: ServerBindingSite`** — `{ validations: ServerValidations; node: Node; part: string }`, built with `validations.at(node, part)` (decision 7 says what `node`/`part` are): `parseServerTemplateExpression`, `parseServerClassExpression`, `parseServerTargetCondition` (✅ `expression-compiler.ts:676`, `:686`, `:725`). Call sites — server: ✅ `:166`, `:401`, `:473`, `:485`, `:503`, `:517`, `:535`, `:744`, `:761`, `:778`, `:795`, `:874`, `:1145`, `:1151` and the attribute pre-scan in `hasDynamicAttributeBindings` (`:1173-1201`), plus the `soleHtmlContentFragment` caller at ✅ `:223` (forEach, passes `forEachVariables`); markdown: ✅ `:220`, `:253`, `:314`, `:344`, `:544`. (All line numbers in this log are **pre-edit**, against the current `main`-based tree.) `doServerParse` (✅ `:653-671`) keeps its exact message choice (element thunk first, then the server rule's message) and keeps rethrowing non-grammar errors unchanged (a compiler bug still crashes).
4. **The `$parent` guard reports too.** `guardServerParentBinding` (✅ `:642-645`) takes the `site` and the placeholder: it reports `UNSUPPORTED_TARGET_PARENT_MESSAGE` and returns the placeholder. It is called only from the three server choke points (✅ `:682`, `:688`, `:730`). **The placeholder is the whole return value of the rule, never mixed with the parsed result:** today `:682` returns `[guardServerParentBinding(fragment), isDynamic]`; it becomes `return fragment.parentDepth === 0 ? [fragment, isDynamic] : reportParentAndReturn([new RenderFragment(''), false])` — i.e. the guarded template rule returns the full `template` tuple `[new RenderFragment(''), false]`. With the location-keyed collector the message is no longer at risk (the pre-parse reports it under the text node's key), but `isDynamic === true` with an empty fragment would steer `:894` into a dynamic branch with a meaningless fragment; the non-dynamic tuple keeps every caller on its existing static branch, like every other placeholder. **`parseServerCondition` (hydrate, ✅ `:716-717`) drops the guard** and returns `doParse(...)` directly: the guard there is dead code — `conditionIsInteractive` (✅ `jay-html-compiler-phase.ts:103`) returns `true` for any condition that references `$parent`, so such an `if` takes hydrate's interactive branch and never reaches `parseServerCondition` (✅ `jay-html-compiler-hydrate.ts:301`; ✅ spy probe: `calls=[]` in 4 `$parent` shapes, reviewer probe in scratch). After this no `ServerTargetValidationError` is thrown or caught anywhere, so the three error classes and both catches (✅ server `:1310-1318`, markdown `:586-587`) are **deleted** (✅ the only users are those three files; ✅ no test under `test/` references any of the deleted symbols — grep of `test/` for the three class names is empty).
5. **Placeholders, by rule:** `template` → `[new RenderFragment(''), false]` (not dynamic → static branch; a sole text child with this placeholder renders through `renderServerNode`, see 7), `classExpression` → `new RenderFragment('')` (no `Import.dynamicAttribute` → static branch, ✅ `:1190`, `:503-514`), `condition` → `new RenderFragment('false')` (also used for boolean attributes, ✅ `:473` `parseServerTargetCondition`). (`:874` is not a condition site: it is the `data-jay-dynamic` attribute's `parseServerTemplateExpression` in `renderServerElementContent`, so it gets the `template` placeholder; its key is in 7.) ✅ Probed (emulated collector+placeholder probe, scratch `p296/`): every DL#253 invalid fixture and the criteria cases compile without a throw. ✅ Boolean `false` placeholder probed: `disabled="{title ==}"` gives exactly 1 render-site report (`renderServerAttributes`) and no crash; `disabled="{title ^= 'x'}"` gives 0 reports (the boolean grammar accepts it, today too). The existing fixture `basics/invalid-boolean-attribute-binding` (`<button disabled="{title ==}">`, DL#253 `describe.each` at ✅ `generate-server-element.test.ts:95`, green) pins it. Their code never ships: see 6.
6. **File result unchanged in shape.** If the collector is non-empty, the file returns `new WithValidations('', [...rendered.validations, ...validations.messages])` — empty output, as today (DL#253 tests assert `val === ''`); this `val === ''` + validations return **remains**, only the source of the messages changes. Otherwise the file is rendered as today and returns `rendered.validations`.
7. **Every parse site reports; the collector dedupes by source location.** The server parses one binding several times: a sole text child at the coordinate pre-parses ✅ `:649` (`renderServerElementAsString`), `:894` (`renderServerElementContent`), `:1121` (`soleHtmlContentFragment`) and then at the render (`:119` / `:583`); an attribute in the pre-scan `hasDynamicAttributeBindings` (✅ `:1173-1201`, called from `:659` and `:921`) and then in the render. All of them report into the one `context.validations`. `ServerValidations.report(site, messages)` keeps the messages only the **first** time it sees the location key `(site.node, site.part)` and drops later reports for the same key. The key is the parsed node-html-parser node object (the compiler walks one parsed tree per file — ✅ emulated probe: plain, `<pre>`, forEach and async-group cases each give 1 per binding; ✅ no clones: the server and markdown compilers never parse or clone nodes; the only parse is `jay-html-parser.ts` (load) and the only tree move is `assign-coordinates.ts:261`, which moves existing children with `appendChild` before the collector exists; headless-template, forEach and async probes give 1 report each — scratchpad `p296/zz-probe296-hl.test.ts`, `hl2.out`; headless `if` at `:401` not probed) plus a part name:

   | Parse                                                                                                                                                   | `node`                                                                                       | `part`                              |
   | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------- |
   | text (`parseServerText`, both its internal parses `:1145`, `:1151`; reached from `:119`, `:583`, `:649`, `:894`, `:1121`)                               | the text node                                                                                | `'text'`                            |
   | attribute, class, style, property, boolean (`:473`, `:485`, `:503`, `:517`, `:535`, `:744`, `:761`, `:778`, `:795`, pre-scan `:1182`, `:1189`, `:1192`) | the element                                                                                  | lower-case attribute name           |
   | `if` (`:166`, `:401`)                                                                                                                                   | the element                                                                                  | `'if'`                              |
   | `data-jay-dynamic` (`:874`, and the pre-scan, which parses it as an ordinary attribute)                                                                 | the sole text child if its trimmed text equals the trimmed attribute value, else the element | `'text'`, else `'data-jay-dynamic'` |
   | markdown (`:220` text node `'text'`; `:253` element `'if'`; `:314` sole text child `'text'`; `:344` element + attribute name; `:544` element `'if'`)    | as listed                                                                                    | as listed                           |

   One helper, `dataJayDynamicSite(element, validations)`, computes the `data-jay-dynamic` key for both `:874` and the pre-scan, so the two never disagree. It must find the sole text child with the same `filterContentNodes(…, true)` filter as `:649` / `:894`, or the key would differ from the text pre-parse's. Edge case (existing, not new): the pre-parse at `:223` uses `forEachVariables`, so a scope-dependent message is built against the item scope; first report wins, as with today's throw. The `data-jay-dynamic` rule exists because the slow-render pass writes the attribute with the same binding as the element's text: when they are the same binding, the text and the attribute are one source location.

   Consequences: a binding parsed 2–3 times reports once; a parse that happens only at a pre-step (the async-string `data-jay-dynamic`, which `renderServerAttributesAsString` skips at ✅ `:735` and which has no `:874` equivalent — only the pre-scan at `:659` parses it) still reports; identical messages at **different** locations both appear (✅ probe: `<span>{title ^= 'x'}</span><b>{title ^= 'x'}</b>` → 2). No call site chooses a collector, so no site can pick the wrong one. **Order rule:** messages are listed in first-report order (the first parse of each location fixes its position). When a pre-parse and the render would build different text for the same location, the first report's text wins; ✅ probe: every single-error case gives the same text as today's throw, which is also first-parse-wins.

   The "non-empty throwaway means non-dynamic" rule of the previous revision is **removed**: there is no throwaway. The full-tuple `$parent` placeholder (decision 4) stays only to keep callers on static branches.

   **The attribute pre-scan reports too.** `hasDynamicAttributeBindings`' exported signature changes to `(element, variables, validations)` (✅ only callers are `:659` and `:921`; grep of `packages/` finds no other user). Behaviour change, intended: on an invalid attribute the pre-scan used to throw; it now reports (first, so its text is the listed one — same text as the render's, both built by `elementParseForAttribute`, ✅ `:1163-1171`), gets the placeholder and may return `false`. The element then renders on its static path; the render's report for the same key is dropped. ✅ No element is rendered twice (✅ `:1078`, `:1104`).

8. **Markdown target is in scope.** It calls the same three choke points (✅ `jay-html-compiler-markdown.ts:220`, `:253`, `:314`, `:344`, `:544`) and has the same catch, so the signature change forces the edit anyway; leaving it on a throw would keep a second mechanism alive. Cost: one context field, one result check.
9. **Out of scope:** `$parent` inside a server `forEach` (⚠️ reviewer probe: `$parent.title` compiles to `vs.title` with no report — separate bug, follow-up), unknown-field (non-parse) validations on server `w()` sites (follow-up PR; see Design → Extension), element-target `renderAttributes`/style validations, and `jay-stack validate` dedupe (sibling efforts).
10. **Feedback loop: neither** (see last section). No version bumps. Tests use `toEqual` / `toHaveLength`, never `toContain`.

## Background

The server target (`jay-html-compiler-server.ts`) compiles a jay-html file into one `renderToStream` function. Its render sites wrap only `fragment.rendered` in `w(...)` and drop `fragment.validations` (♻️ DL#253 Problem, `w()` at ✅ `:99-101`). DL#193 and DL#253 worked around that by throwing a tagged error from the parse choke points and catching it once in `generateServerElementFile` (✅ `:1310-1318`). The markdown target (DL#257) copied the same catch (✅ markdown `:584-589`).

`jay-stack validate` and the SSR build treat every server validation as an error (✅ `stack-cli/lib/validate.ts:2300-2307`, `:2613-2621` push each with `[SSR]`; ✅ `stack-server-build/lib/generate-ssr-response.ts:512` runs `checkValidationErrors`).

## Problem

A throw aborts the whole render, so:

1. **Only the first invalid binding is reported.** `<span>{title ^= 'x'}</span><b class="{title ^= 'y'}">` gives one `[SSR]` error; the author fixes it, rebuilds, and only then sees the second. DL#253 accepted this as a trade-off (♻️ DL#253 TL;DR 6).
2. **Earlier validations are lost.** Validations already on fragments (e.g. an unknown field in an `if` condition, threaded at ✅ `:186` — ✅ probed: `<span if="nosuch">` alone gives server validations `["the data field [nosuch] not found in Jay data"]` and the file renders, or async-template validations at ✅ `:1078`, `:1104`) are in the partial `rendered` tree that the catch discards; the catch returns only `e.validations` (✅ `:1315`).

The element target compiles the same file and reports every error (♻️ DL#253 TL;DR 6), so the SSR list is shorter and different from the client list.

## Prior Art / Adjacent Mechanisms

- **Element target:** each fragment carries its own `validations`, merged up the tree. That is the "complete" model, but on the server it needs every `w()` site to merge — 13 template sites, 3 class sites and the boolean site (♻️ DL#253 Prior Art). DL#253 rejected that because a future site can forget it.
- **DL#193 / DL#253 throw:** one choke point, one catch, no missed sites; but first-error-only. This log keeps the choke-point property (no site needs to remember anything) and drops the abort.
- **Async templates** already accumulate into a local `templateValidations` array (✅ `:1078`, `:1104`) — a local collector. `ServerValidations` is the same idea at file scope.
- **Markdown `renderOpen`** pushes `fragment.validations` into a local array (✅ markdown `:339-358`); unchanged.

## Q&A

- **Q: Why not return a fragment carrying the validation (the element model)?** A: The server `w()` sites drop fragment validations; a carried error would vanish exactly like unknown-field validations do today. That fix is the follow-up's, site by site. The collector works without touching any `w()` site.
- **Q: Why a mutable collector instead of a pure return value?** A: The choke points are called from ~20 sites in two renderers; a side channel at the choke point is the only way to cover them all without editing each. It is scoped to one `generate…File` call, created there and read there — no global state.
- **Q: Is the placeholder code ever emitted?** A: No. A non-empty collector means the file returns `''` (TL;DR 6). Placeholders only need to keep the _compiler_ running: each one steers its callers into an existing static branch.
- **Q: Could a placeholder make a later step throw?** A: ✅ No, for every probed shape (reviewer's emulated probe over the DL#253 invalid fixtures and the criteria cases; boolean attribute ✅ probed, see TL;DR 5). Static branches use the raw attribute text (`escapeStaticAttrForJs(attrValue)`, ✅ `:500`, `:514`). `if (false)` is a valid condition. A text placeholder `['', false]` makes `parseServerText` return early (✅ `:1150`). Criterion 5 keeps every DL#253 fixture green, including the existing `invalid-boolean-attribute-binding`.
- **Q: Trace of the two-binding case?** A: `<span>{title ^= 'x'}</span><b class="{title ^= 'y'}">`: `<span>`'s sole text child: coordinate pre-parse at `:894` → `parseServerText(…, context.validations)` (✅ `:1141`) → `parseServerTemplateExpression(…, validations.at(textNode, 'text'))` (✅ `:1145`) → `doServerParse` catches `GrammarSyntaxError`, reports the element message under key `(textNode, 'text')`, returns `['', false]` → `parseServerText` returns early (✅ `:1150`) → `dynamicTextFragment` `null` → children loop → `renderServerNode` (`:119`) parses the same text node again → same key → dropped → rendering continues to `<b>` → class site (✅ `:503`) → `parseServerClassExpression` reports the second message, returns `RenderFragment('')` with no `Import.dynamicAttribute` → static class branch (✅ `:503-514`, uses raw attribute text) → render finishes → result check at ✅ `:1305` sees 2 messages and returns `WithValidations('', [...])`. The other sites branch the same way on `isDynamic` or on the fragment's imports: ✅ `:119` (text), `:485` (attribute), `:503` (class), `:473` (boolean), `:874` (`data-jay-dynamic`, a template parse whose failure leaves `dynamicTextFragment` `null`).
- **Shared cause (why the previous revisions kept leaking).** Review rounds 2, 3 and 5 each found a case the per-call-site "reporting vs throwaway collector" table got wrong: sole text children double-reported by pre-parses (`:649`/`:894`/`:1121`); `data-jay-dynamic` parsed only at a pre-parse (`:874`); then the async string path, where `data-jay-dynamic` is parsed _only_ by the pre-scan (`:659`) because `renderServerAttributesAsString` skips it (`:735`) — `<div><div when-loading="po1">L</div><div when-resolved="po1"><span data-jay-dynamic="{title ^= 'x'}">foo</span></div></div>` would have gone from 1 message to 0. The cause is one assumption: _that each binding has exactly one designated reporting parse, which every call site must know_. The parse topology (which pre-steps parse what, on which path) is not uniform, so any per-site table is a guess that the next path breaks. TL;DR 7 removes the assumption: every parse reports, and "once" is enforced where the messages land, by source location.
- **Q: Which wording does a `data-jay-dynamic` binding get?** A: The first parse's: `:874`'s text-style (`parseTextExpression`) on the sync path, the pre-scan's attribute-style on the async string path. It is not guaranteed to match the element target (✅ probe: element gives attribute-style for a static child, 2 messages for the same child); criterion 2 pins the server text with `toMatch` there.
- **Q: Would the pre-scan and render report the same attribute twice?** A: Both report; the second report has the same key `(element, attribute)` and is dropped (TL;DR 7). Both build the message with `elementParseForAttribute` (✅ `:1163-1171`), so the text is identical either way (♻️ DL#253 Q&A on style: the pre-scan's message was already the reported one).
- **Q: Does `parseServerText` double-report?** A: It is called 2–3 times per sole text child, so without dedupe two sole-text bindings give 4 (✅ reviewer's emulated probe). With the location key they give 2 (✅ emulated probe, see below). Markdown has no pre-parse and no duplicates (✅ probe); it uses the same keys anyway.
- **Probe of the key approach** (✅ emulated in scratch: choke points report into one per-file collector keyed by `(node, part)`, `data-jay-dynamic` keyed per TL;DR 7; real lib as baseline). Server message counts, today → with keys: two sole texts 1 → **2**; text + class 1 → **2**; same message at two places 1 → **2**; unknown-field `if` + invalid text 1 → **2** (`['the data field [nosuch] not found in Jay data', 'Failed to parse expression [{title ^= \\'y\\'}]…']`); two `$parent` `if`s 1 → **2**; mixed text, `<pre>`, forEach, async sole text, `data-jay-dynamic` static child and same child (sync and async), boolean, attribute pre-scan, `$parent` text, `$parent` `if`, `$parent` `data-jay-dynamic` same child: 1 → **1**, same message text as today for these single-error cases (for `data-jay-dynamic` the text is the first parse's, see the Q&A below); async `<button disabled="{title ==}">` 0 → 0 and async `<span>{$parent.title}</span>` 0 → 0 (unchanged gaps, Scope Pre-mortem). No crash in any case; every error case returns `val === ''`.
- **Q: In what order are messages listed?** A: `rendered.validations` (fragment-threaded, document order) first, then collected messages in **first-report order** (a location's position is fixed by its first parse, which may be a pre-parse). That is mostly document order, not strictly: e.g. a headless instance's `if` (✅ `:401`) is parsed after its children. See Trade-offs.
- **Q: Can two identical messages appear?** A: Yes, for two identical invalid bindings in different places — that is correct, and why the dedupe key is the location, never the message text. Deduping is the `jay-stack validate` sibling effort's concern, not the compiler's.
- **Q: Does anything outside these three files catch `ServerTargetValidationError`?** A: ✅ No — grep over `packages/` (excluding `node_modules`, `dist`) finds only `expression-compiler.ts`, the server file and the markdown file. The class is not re-exported from a public API used elsewhere.

## Design

### `expression-compiler.ts`

```ts
/** Validations a server-side render collects for one file (DL#296). */
export interface ServerBindingSite {
    readonly validations: ServerValidations;
    readonly node: Node; // node-html-parser node: the text node or the element
    readonly part: string; // 'text' | 'if' | lower-case attribute name
}

export class ServerValidations {
    private readonly collected: string[] = [];
    private readonly reportedParts = new WeakMap<Node, Set<string>>();
    at(node: Node, part: string): ServerBindingSite {
        return { validations: this, node, part };
    }
    /** Keeps the first report per source location; later parses of the same binding are dropped. */
    report(site: ServerBindingSite, messages: string[]): void {
        const parts = this.reportedParts.get(site.node) ?? new Set<string>();
        if (parts.has(site.part)) return;
        parts.add(site.part);
        this.reportedParts.set(site.node, parts);
        this.collected.push(...messages);
    }
    get messages(): readonly string[] {
        return this.collected;
    }
}

function doServerParse(expression, startRule, elementParse, vars, site: ServerBindingSite) {
    try {
        return parse(expression, parseOptions(startRule, vars));
    } catch (e) {
        if (!(e instanceof GrammarSyntaxError)) throw e; // compiler bug: unchanged
        const elementValidations = elementParse();
        site.validations.report(
            site,
            elementValidations.length > 0
                ? elementValidations
                : [buildParseFailureMessage(expression, startRule, e)],
        );
        return serverPlaceholderFor(startRule);
    }
}

function serverPlaceholderFor(startRule: 'template' | 'classExpression' | 'condition') { … } // TL;DR 5

function guardServerParentBinding(fragment, site, placeholder) {
    if (fragment.parentDepth === 0) return fragment;
    site.validations.report(site, [UNSUPPORTED_TARGET_PARENT_MESSAGE]);
    return placeholder;
}
// template choke point (:682): guard the fragment, and on report return the WHOLE
// template placeholder [new RenderFragment(''), false] — never [placeholder, isDynamic].
```

`parseServerTemplateExpression(expression, vars, elementParse, site)`, `parseServerClassExpression(expression, vars, site)`, `parseServerTargetCondition(expression, vars, elementParse, site)` pass the site through. A `$parent` report and a grammar report on the same site share the key, so one binding never gives both. Delete `ServerTargetValidationError`, `UnsupportedServerParentBindingError`, `ServerExpressionParseError`; keep `UNSUPPORTED_TARGET_PARENT_MESSAGE` and update the DL#193 doc comment above it (✅ `:596-605`) to say the message is reported to the collector.

### Hydrate: remove the dead guard

`parseServerCondition` (✅ `expression-compiler.ts:716-717`) uses `doParse` (non-throwing on grammar errors) and then the guard, which throws `UnsupportedServerParentBindingError` when `parentDepth > 0`. ✅ It has exactly **one** call site: `jay-html-compiler-hydrate.ts:301` (grep of `lib/` for `parseServerCondition`; the other hit, `:29`, is the import). There is no catch in the hydrate compiler.

- ✅ Probed: a top-level `if="$parent.title"` and `if="$parent.slowFlag"` on hydrate give a "no parent scope" validation and do not throw — top-level guard variables have no parent (`:298-300`), so `parentDepth` never exceeds 0 there.
- ~~⚠️ Assumed: an `if` with `$parent` inside a fast `forEach` reaches `parentDepth > 0` and throws today.~~ **Falsified:** `conditionIsInteractive` (✅ `jay-html-compiler-phase.ts:103`) returns `true` whenever the condition references `$parent`, so the `if` takes the interactive branch (`parseCondition`, not `:301`). ✅ Spy probe: `parseServerCondition` `calls=[]` in 4 `$parent` shapes. The guard never fires.

Decision (subtraction): `parseServerCondition` returns `doParse(expression, 'condition', vars)` with no guard; no `guardHydrateParentBinding` is added. Hydrate output is unchanged because the guard was unreachable. The existing test `hydrate-invalid-non-interactive-condition` (✅ `generate-element-hydrate.test.ts:132`) keeps covering the non-throwing path.

### `jay-html-compiler-server.ts`

- `ServerContext` gains `validations: ServerValidations`; `generateServerElementFile` creates it (✅ context literal before `:1286`).
- Every choke-point call passes `context.validations.at(node, part)` with the key from TL;DR 7's table (sites in TL;DR 3). `parseServerText(node, variables)` → `(node, variables, validations)` builds `validations.at(node, 'text')` itself; `soleHtmlContentFragment(childNodes, variables)` → `(childNodes, variables, validations)`; `hasDynamicAttributeBindings(element, variables)` → `(element, variables, validations)`. Every caller passes `context.validations`; no other collector exists.
- `dataJayDynamicSite(element, validations)`: one helper for the `data-jay-dynamic` key, used by `:874` and by the pre-scan.
- Replace the try/catch at `:1305-1318` with a plain call, then:
  ```ts
  if (context.validations.messages.length > 0)
    return new WithValidations('', [...rendered.validations, ...context.validations.messages]);
  ```

### `jay-html-compiler-markdown.ts`

Same: `MarkdownContext.validations`, pass `validations.at(node, part)` at ✅ `:220`, `:253`, `:314`, `:344`, `:544` (keys in TL;DR 7), remove the catch at ✅ `:586-587` (try/catch `:584-589`), add the same result check before building the file.

### Extension (the follow-up, not this PR)

The unknown-field follow-up can report a successful parse's non-parse validations from the same choke point (`validations.report(fragment.validations)` after `parse(...)`) instead of editing every `w()` site. When it does, it must stop threading condition validations (✅ `:186`, `:420`, markdown `:263`, `:552`) or they are listed twice, and it must decide whether a file with only non-parse messages still renders (today such files render, ✅ test "keeps rendering a file with an unknown-field binding"). A severity split (blocking vs non-blocking) on `ServerValidations` is the natural place for that.

## Verification Criteria

1. **Two invalid bindings, both reported (server).** New fixture `basics/invalid-two-bindings`: `<div><span>{title ^= 'x'}</span><b class="{title ^= 'y'}">a</b></div>`. Assert `elementFile.validations` `toHaveLength(2)`, `serverFile.validations` `toEqual(elementFile.validations)` (exactly 2 — the `<span>` sole text child is pre-parsed at `:894` and parsed again at `:119`, so this also pins the location dedupe), `serverFile.val` `toEqual('')`.
2. **Sole-text bindings report once each (server).** New fixtures, each asserting `val === ''`. The non-`data-jay-dynamic` fixtures and `invalid-async-data-jay-dynamic-static-child` assert server `toEqual(elementFile.validations)` (for the async static child the pre-scan's attribute-style wording matches the element target's 1 message). `invalid-data-jay-dynamic-static-child`, `invalid-data-jay-dynamic-same-child` and `invalid-async-data-jay-dynamic-same-child` instead assert `toHaveLength(1)` and `validations[0]` `toMatch(/^Failed to parse expression \[\{title \^= \\'x\\'\}\]/)` (escaping as at ✅ `generate-server-element.test.ts:78`) — ✅ probe: the element target gives attribute-style wording for the static child and 2 messages for the same child, while server `:874` uses `parseTextExpression` (text-style):
   - `basics/invalid-two-text-bindings-server`: `<div><span>{title ^= 'x'}</span><b>{title ^= 'y'}</b></div>` → 2 messages (emulated probe without TL;DR 7: 4).
   - `basics/invalid-mixed-text-binding`: `<div>a {title ^= 'x'} b</div>` → 1 message.
   - `basics/invalid-pre-text-binding`: `<pre>{title ^= 'x'}</pre>` → 1 message.
   - `basics/invalid-text-binding-in-foreach`: a `forEach` item `<li>{title ^= 'x'}</li>` → 1 message.
   - an async template: a `when-loading` + `when-resolved` group on the same promise (a lone `when-resolved` is not rendered by the server), the resolved element with a sole invalid text child → 1 message (covers the `:649` → `:583` path).
   - `basics/invalid-data-jay-dynamic-static-child`: `<div><span data-jay-dynamic="{title ^= 'x'}">foo</span></div>` → server gives exactly 1 message (`Failed to parse expression [{title ^= 'x'}]…`), `val === ''` (today: 1 by throw; a throwaway at `:874` would give 0).
   - `basics/invalid-data-jay-dynamic-same-child`: `<div><span data-jay-dynamic="{title ^= 'x'}">{title ^= 'x'}</span></div>` → exactly 1 message (pins the equality key in TL;DR 7).
   - `basics/invalid-async-data-jay-dynamic-static-child`: `<div><div when-loading="po1">L</div><div when-resolved="po1"><span data-jay-dynamic="{title ^= 'x'}">foo</span></div></div>` → exactly 1 message, `val === ''` (✅ today: 1 by throw; with a per-site throwaway table: 0; ✅ emulated key probe: 1). The only parse is the pre-scan at `:659`.
   - `basics/invalid-async-data-jay-dynamic-same-child`: same group with `{title ^= 'x'}` as the span's text → exactly 1 (✅ emulated probe: 1).
   - `basics/invalid-same-binding-two-places`: `<div><span>{title ^= 'x'}</span><b>{title ^= 'x'}</b></div>` → exactly 2 identical messages (pins "location, not text"; ✅ emulated probe: 2).
3. **An earlier validation is kept before an error.** (✅ the `if` unknown-field half is confirmed by probe, see Problem 2.) New fixture `basics/unknown-field-before-invalid-binding`: `<div><span if="nosuch">a</span><b>{title ^= 'y'}</b></div>`. Assert server `toEqual(elementFile.validations)` and pin the strings: `validations[0]` `toEqual('the data field [nosuch] not found in Jay data')` (✅ probed text) and `validations[1]` `toMatch(/^Failed to parse expression \[\{title \^= \\'y\\'\}\]: /)` (same escaping as the existing assertion at ✅ `generate-server-element.test.ts:78`), `toHaveLength(2)`, `val === ''`. If the element message differs in wording, the expected value is the element target's, per DL#253 parity.
4. **Two invalid bindings in the markdown target**: new fixture `basics/invalid-two-text-bindings`: `<div><span>{title ^= 'x'}</span><b>{title ^= 'y'}</b></div>` through `generateMarkdownElementFile`. Assert validations `toHaveLength(2)` and `val === ''`. ✅ Probed: today it gives 1 message.
5. **No regression:** all DL#253 tests stay green unchanged (one-error fixtures still give exactly the element's single message and `val === ''`); the existing `basics/invalid-boolean-attribute-binding` (`disabled="{title ==}"` → exactly the element's message, no throw) pins the `false` placeholder; plus the new fixture `basics/parent-binding-top-level`: `<div><span if="$parent.title">a</span></div>` on the server reports `[UNSUPPORTED_TARGET_PARENT_MESSAGE]` exactly once and `val === ''` (green before and after).
6. **Two `$parent` bindings** in one server file report the message twice (one per binding).
   6a. **`$parent` in a sole text child is not lost at a pre-parse** (TL;DR 4 + 7): new fixture `basics/parent-binding-sole-text`: `<div><span>{$parent.title}</span></div>` → server `validations` `toEqual([UNSUPPORTED_TARGET_PARENT_MESSAGE])` (exactly 1), `val === ''`. Without the full-tuple placeholder this gives 0.
   6b. **`$parent` with the `data-jay-dynamic` same-child rule**: `<div><span data-jay-dynamic="{$parent.title}">{$parent.title}</span></div>` → exactly 1 message.
   6c. Existing DL#193 `$parent` server tests stay green unchanged: `renders $parent bindings inside a forEach on the server target (DL#193)` (✅ `generate-server-element.test.ts:288`) and the DL#241 ones (✅ `:346`, `:376`). ✅ grep: no existing server test asserts `UNSUPPORTED_TARGET_PARENT_MESSAGE` at top level, so criteria 5, 6, 6a, 6b are its first pins.
7. **Pre-scan dedupe:** a single invalid attribute on an element that triggers `hasDynamicAttributeBindings` reports exactly one message (`toHaveLength(1)`) — covered by the existing `invalid-attribute-binding` test.
8. **Hydrate unchanged:** removing the dead guard changes no hydrate test; the existing `hydrate-invalid-non-interactive-condition` test stays green. No new hydrate test (the guard was unreachable, so there is nothing to pin).
9. `yarn confirm` green in jay.

## Scope Pre-mortem

- _"The placeholder made the compiler crash on fixture X."_ → Criterion 5 runs every invalid fixture; a crash there is a placeholder bug, fixed in `serverPlaceholderFor`, never by restoring the throw.
- _"Hydrate `$parent` behaviour changed."_ → The removed guard was unreachable (I1 probe); criterion 8.
- _"The pre-scan now returns `false` on an invalid attribute."_ → Intended (TL;DR 7): the element takes its static path and the render reports the message once; no element renders twice.
- _"Messages duplicated."_ → The collector keeps one report per source location (TL;DR 7, criteria 1–2); condition threading still carries only non-parse messages, which the collector never sees in this PR.
- _"A binding was parsed only at a pre-step and its message vanished."_ → Impossible by construction: every parse reports (criterion 2, async `data-jay-dynamic`).
- _"A cloned node reported a binding twice."_ → ✅ no clones (TL;DR 7: no parse/clone in the server or markdown compilers; headless-template, forEach and async probes give 1 each). Headless `if` (`:401`) is untested.
- _"`<span>{$parent.title}</span>` inside `when-resolved` gave no message."_ → Known, unchanged: 0 messages today and after (✅ emulated probe, both); the async string path does not reach the `$parent` guard for it. Out of scope, follow-up with the forEach `$parent` bug.
- _"Scope creep into unknown-field reporting."_ → Explicitly the follow-up; the existing "keeps rendering a file with an unknown-field binding" test must stay green unchanged.
- _"Touched element-target style or validate dedupe."_ → Not in this diff; sibling efforts.
- _"A `$parent` message disappeared at a pre-parse."_ → The pre-parse reports it under the text node's key (TL;DR 4, 7; criteria 6a, 6b).
- _"A boolean attribute inside `when-resolved` was not reported."_ → Known, unchanged: `renderServerAttributesAsString` skips non-empty boolean attributes there. Out of scope.
- _"Children's bindings were not reported."_ → Known, unchanged: structural early returns (html-content mixed with elements, a `validateForEachAccessor` failure) stop before the children. This PR reports all bindings it _parses_; it does not add parses.
- _"Messages are not in strict document order."_ → Parse order (see Q&A); e.g. headless instance `if` at `:401` comes after its children.

## Implementation Plan

1. **Red first.** Add fixtures and tests for criteria 1, 2, 3, 4, 6 (red), plus the criterion-5 fixtures (green before and after) in `test/jay-target/generate-server-element.test.ts` and `generate-markdown-element.test.ts`, each with the bug doc comment (Bug / Found in: Design Log #296 / Expected / Actual: only the first message). Run them: they must fail with one message.
2. Re-check the ✅ probe claims (boolean `false` placeholder, `findHtmlContentBindings`, `data-jay-dynamic` key) against the real implementation. (Node identity is ✅ resolved, TL;DR 7.)
3. Add `ServerValidations`, placeholders and the reporting guard in `expression-compiler.ts`; remove the guard from `parseServerCondition`; delete the three error classes.
4. Thread the collector through the server target; replace the catch with the result check.
5. Same for the markdown target.
6. Green: new tests and all existing tests; `yarn confirm`.
7. Append Implementation Results; set status `[Implemented]` here and in the index.

## Examples

Before (server, `jay-stack validate`):

```
[SSR] Failed to parse expression [{title ^= \'x\'}]: …
```

After:

```
[SSR] Failed to parse expression [{title ^= \'x\'}]: …
[SSR] Failed to parse expression [title ^= 'y']: …
```

(exact text = the element target's messages for the same bindings.)

## Trade-offs

- **Order:** fragment-threaded validations come before collected ones, so an error located _before_ a threaded warning is listed after it. Cheap and deterministic; true document order would need one channel, which the follow-up can give by moving non-parse validations into the collector too.
- **Mutable side channel** vs pure fragments: chosen because the `w()` sites drop fragments; scoped to one file compile.
- **Location-keyed dedupe vs a per-site "who reports" table:** the table was cheaper to state but needed every call site to know the parse topology, and failed three times (Q&A, Shared cause). The key costs one `WeakMap` per file and a `site` argument; no call site makes a choice. Parse count is unchanged.
- **First report wins the text:** if a pre-parse and the render ever built different messages for one location, the pre-parse's text is listed. Today's throw had the same first-parse-wins behaviour (✅ probe: same texts).
- **`data-jay-dynamic` wording follows the first parse** (text-style sync, attribute-style async), not the element target; accepted, pinned by `toMatch` in criterion 2.
- **Node-object key, not `(source offset, part)`:** safe because no path clones nodes (TL;DR 7); a string offset key stays the fallback if one ever does.
- **Output on error stays `''`** rather than a partially-correct file: the SSR build already refuses files with validations, so a partial file has no consumer.

## Agent Feedback Loop (jay-feedback)

**Neither.** This changes how many existing validations reach the agent, not what it should learn or a new mistake to catch. The effect on the loop is positive: one `jay-stack validate` run now lists every invalid binding in a file, so an agent fixes them in one pass instead of one rebuild per binding.

## Implementation Results

**Deviations from the design**

- `ServerBindingSite.node` is typed `object` (the node-html-parser node used as a `WeakMap`-style identity key) rather than a concrete node type, so text nodes and elements share one key type.
- In the `hasDynamicAttributeBindings` pre-scan, the identical `PROPERTY` and generic attribute branches were merged into one; behaviour unchanged.
- Markdown target, sole-text-child parse: reported under the sole child's key, or under the element's key when the child is not sole, so a pre-parse and the render parse share one location.
- The three error classes (`ServerTargetValidationError` and subclasses) are deleted as planned; no remaining references.

**Red-first evidence** (`git stash push -- packages/compiler/compiler-jay-html/lib`, new tests run against the old lib): 7 failed, each with exactly 1 message where more were expected — markdown `reports two invalid text bindings`; server `invalid-two-bindings`, `invalid-two-text-bindings-server`, `invalid-same-binding-two-places` (×2 tests), `unknown-field-before-invalid-binding`, `parent-binding-two-places`. The single-binding pins (criteria 2 one-message fixtures, data-jay-dynamic same-location, `parent-binding-top-level`/`sole-text`/`data-jay-dynamic-same-child`) were green before and after, as criteria 2, 5 and 6a–6b predict (the throw already gave exactly 1).

**Test results**

- `compiler-jay-html`: 978/978 passed (1 expected fail, 4 skipped, pre-existing), 32 files.
- `yarn confirm`: 61 packages green; exit 1 on `@jay-framework/dev-server` only, which aborted the 12 packages after it. The failure is timing-related and unrelated to this change: a confirm run failed 30 s hook timeouts plus one hydrate fixture compare while another build ran on the machine; a standalone dev-server run failed a different test (`action-router-polling` "runs the handler once across a re-POST", 200 vs 202); both failing files pass alone (229/229). The aborted packages, run separately after a full build, all pass (jay-stack-cli 405, a11y-validator 457, design-system-validator 437, editing-policy 922, seo-validator 113).

- Review round 1: the CHANGELOG now lists the public API change (`hasDynamicAttributeBindings` third argument, removed error classes) as a separate **Breaking (DL#296)** entry.

**Claims falsified:** none.

Live check (QA, 2026-12-28): `jay-stack validate` on the smoke-test example with two invalid text bindings on one page. On main it reported one `[SSR]` and one `[Markdown]` error (4 errors total). On this branch it reports both bindings for each target (6 errors total).
