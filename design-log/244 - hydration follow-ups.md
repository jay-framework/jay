# 244 — hydration follow-ups: binding classification, async siblings, loose body text

Status: **Implemented** (2026-12-06, uncommitted for review). Follow-up to DL#243 (its deferred items) and DL#241/#242.

## Decisions for the Implementer (TL;DR)

1. **Text bindings are classified by the expression grammar, not a regex.** A new pegjs start rule
   `textBindingPaths` returns the path of every `{…}` binding in a text as `string[][]`. It is used by
   `textHasInteractiveBindings`, `textCoordinate` and `findHtmlStringBindings`.
2. **Unknown roots are interactive.** `{.}` and `$parent` are classified interactive. Adopting a static
   value is harmless; freezing a live one is not (DL#241).
3. **Conditions keep their regex.** `extractConditionIdentifiers` only errs towards "interactive"
   (Q3).
4. **An async group is one `STATIC` child.** Under `adoptDynamicElement` (main loop and forEach item
   loop), a `when-loading` / `when-resolved` / `when-rejected` group for one property becomes exactly
   one `STATIC` when it has a `when-loading` element, and nothing otherwise. That matches the SSR: one
   `<div jay-async="p:pending">`, later swapped 1:1.
5. **Async elements never reach `renderHydrateElementContent`.** The main loop checks `checkAsync`
   before `needsWrap`.
6. **Loose text beside a single body root is a validation error**, not a new wrapper. Headless
   instance bodies already wrap it (✅ `assign-coordinates.ts:236`); only `<body>` drops it.
7. **One fixture per item, on all three targets, plus smoke cases.** Server and hydrate must agree.

## Background

DL#243 made every hydrated node findable by coordinate, and left three gaps. A review then found a
fourth, older one: the regex that decides whether a text is interactive.

## Problem

### P1. The text-binding regex freezes live text

`textHasInteractiveBindings` (`jay-html-compiler-phase.ts:72`) finds `{…}` with `/\{([^}]+)\}/` and
takes `split('.')[0]` of the raw text as the root name. Probe against the real parser (✅ executed,
`interactivePaths = {flag, product}`):

| Text               | Parser             | Regex interactive |
| ------------------ | ------------------ | ----------------- |
| `{flag}`           | `vs.flag`          | ✅ true           |
| `{!flag}`          | `!vs.flag`         | ❌ false          |
| `{product . name}` | `vs.product?.name` | ❌ false          |
| `{.}`              | `vs`               | ❌ false          |

A false result makes both server and hydrate treat the text as static. They agree, so nothing
misaligns, but the text never updates after hydration. DL#243's `textCoordinate`
(`jay-html-compiler-shared.ts:388`) inherits the same decision, and adds its own
`/\{[^}]+\}/.test` for "has a binding".

### P2. Async `when-*` among `adoptDynamicElement` children does not compile

Probe (✅ executed): `<div><b if="flag">F</b><span when-loading="p1">Loading {s1}</span><span
when-resolved="p1">{.}</span><span when-rejected="p1">err {message}</span> tail {s1}</div>`.

```figure
 server  <div S0/0> [<b>|<!--jc-->] <div jay-async="p1:pending"><span/></div>  {dim:onAsync(...)}  <!--jc:t0-->tail
          {dim:1 node per async group}         {ok:1 node}

 hydrate adoptDynamicElement('S0/0', [
           hydrateConditional(...)
           {warn:adoptText(vs => `Loading ${vs.s1}`, 'S0/0/1')}
           {warn:adoptText(vs => vs, 'S0/0/2')}            {dim:resolved: wrong scope}
           {warn:adoptText(vs => `err ${vs.message}`, 'S0/0/3')} {warn:validation error}
           adoptText(... 'S0/0/t0') ])
```

- The main loop sends the async element through `renderHydrateElementContent` (`needsWrap`,
  `jay-html-compiler-hydrate.ts:1265`), skipping the `checkAsync` early return in `renderHydrateNode`
  (`:593`). Each `when-*` element is adopted as an element bound against the **page** ViewState:
  `the data field [message] not found in Jay data`.
- The forEach item loop (`:428`) does go through `renderHydrateNode`, gets an empty fragment and emits
  one `STATIC` per element: three entries for one DOM node.
- The swap script (`async-swap-script.ts:13`) replaces the pending `<div>` with the resolved template's
  first child: still one node, same position.

### P3. Loose text beside a single body root is silently dropped

Probe (✅ executed): `<body>hello {s1} <div>{s1}</div></body>`. All three targets render only the
`<div>`. `ensureSingleChildElement` (`jay-html-helpers.ts:79`) counts elements only, and
`assignCoordinates` (`assign-coordinates.ts:106`) takes the first element. Consistent across targets,
so hydration is fine, but the author's text disappears with no message.

The DL#243 pre-mortem named this for headless instances. Those are already handled:
`assign-coordinates.ts:236` counts significant text, so `text <b/>` in a `<jay:x>` body is wrapped in a
`display: contents` div (✅ code read; ⚠️ no fixture yet, added here).

## Prior Art / Adjacent Mechanisms

| Mechanism                                                          | Relation                                                                               |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Expression grammar `template` rule (`expression-parser.pegjs:431`) | Defines what a text binding is: `{ [!] path }`. P1 reuses its sub-rules.               |
| `templateParts` rule (`:454`)                                      | Splits bindings from static text, but returns the raw string; does not parse the path. |
| `referencesParentScope` (DL#241)                                   | Already says "unknown scope ⇒ interactive". P1 extends it to `.`.                      |
| `extractConditionIdentifiers`                                      | Regex for `if=`; errs only towards interactive. Kept (Q3).                             |
| DL#243 two-pass `adoptDynamicElement`                              | `STATIC` takes leftovers in order. P2 only needs the count to match.                   |
| `checkAsync` / `collectAsyncGroups` (server `:786`)                | The server already groups `when-*` by property. P2 mirrors that on hydrate.            |
| Multi-root body wrapping in `ensureSingleChildElement`             | Wraps 2+ elements. P3 rejects the text case instead (Q4).                              |

## Questions and Answers

**Q1. Why a grammar rule, not a better regex?** The grammar is the definition. Whitespace around `.`
and `!`, `$`-identifiers and `{.}` are already there; a regex would copy them and drift.

**Q2. What does `textBindingPaths` return for an unparseable text?** `[]` (via `doParse`'s fallback).
The text compiler already reports the parse failure as a validation; classification adds nothing.

**Q3. Fix conditions too?** No. `extractConditionIdentifiers` picks up every identifier, including
property names after a spaced dot and words inside string literals. Its errors make a condition
interactive, which is the safe direction. Recorded in the pre-mortem.

**Q4. P3: wrap the body, or reject?** Reject (validation first, CLAUDE.md). Wrapping adds a
`display: contents` root and shifts every page coordinate; a page with text outside its root element
is almost always a mistake. Message: `Text "hello {s1}" is outside the body's root element and is not
rendered. Move it inside <div>.`

**Q5. P2: why `STATIC`, not a coordinate comment?** The async group always occupies exactly one DOM
node when it has a `when-loading` element, before and after the swap, so pass 2's order match is
exact. No new surface.

**Q6. P2: an async group without `when-loading`?** The server writes nothing inline, so the group
takes no position. The swap script then finds no placeholder and drops the resolved HTML; that is an
existing async limitation, out of scope here (pre-mortem).

## Design

### P1 — grammar rule

```pegjs
textBindingPaths
  = parts:(textBindingPath / textBindingStatic)* {
    return parts.filter(p => p !== null);
  }

textBindingStatic = [^{}]+ { return null; }

textBindingPath
  = "{" _ bang? _ path:rawPath _ "}" { return path; }

rawPath
  = "." { return ['.']; }
  / head:Identifier tail:(_ "." _ Identifier)* { return [head, ...tail.map(t => t[3])]; }
```

`textBindingPaths` is added to `build:pegjs --allowed-start-rules`. It needs no `Variables`.

```ts
// expression-compiler.ts
export function parseTextBindingPaths(text: string): string[][] {
  if (!text) return [];
  return doParse(text, 'textBindingPaths') ?? [];
}

// jay-html-compiler-phase.ts
export function textHasInteractiveBindings(text: string, interactivePaths: Set<string>): boolean {
  if (interactivePaths.size === 0) return false;
  return parseTextBindingPaths(text).some(
    ([root]) => root === '.' || root === PARENT_TOKEN || interactivePaths.has(root),
  );
}
```

- `textCoordinate`: `if (parseTextBindingPaths(content).length === 0) return null;`
- `findHtmlStringBindings`: iterate the paths, `parseAccessor(path.join('.'), variables)`. A `!` binding
  is boolean, never an HTML string, so the rule's dropped `!` changes nothing.
- `getFallbackForRule` returns `[]` for `textBindingPaths`.

### P2 — async groups in `adoptDynamicElement`

Both loops (`jay-html-compiler-hydrate.ts:400` forEach item, `:1221` main) get the same rule, before
any other element branch:

```ts
const asyncDir = checkAsync(htmlChild);
if (asyncDir.isAsync) {
  if (asyncDir === AsyncDirectiveTypes.loading) childParts.push(`${indent}STATIC`);
  continue; // resolved / rejected: no SSR node of their own
}
```

The `when-loading` element is the one the server renders inline (`jay-html-compiler-server.ts:976`), so
one `STATIC` per group falls out without grouping by property.

### P3 — validation

`ensureSingleChildElement` (or the body pre-check in `parseJayFile`) adds a validation when the body
has exactly one element and any non-whitespace text child. Same rule in `jay-stack validate` (it runs
the compiler's validations).

## Scope pre-mortem — not handled

- **Condition identifier regex** (Q3): kept; errs to interactive only.
- **Async group without `when-loading`** (Q6): resolved content is dropped by the swap script. Own DL
  if it matters.
- **`hydrateAsync`** is called by the swap script but implemented nowhere; resolved content stays static
  after SSR, as today.
- **Multi-root body coordinates**: `assignCoordinates` gives only the first element a coordinate
  before `ensureSingleChildElement` wraps. Not touched here; ⚠️ unverified whether it misaligns.
- **`{.}` inside a non-interactive forEach**: now adopted (TL;DR 2, safe direction). Costs one `adoptText`.

## Implementation Plan

1. **Tests first.**
   - `jay-html-compiler-phase.test.ts`: `textHasInteractiveBindings` for `{flag}`, `{!flag}`,
     `{ ! flag }`, `{product . name}`, `{.}`, `{$parent.x}`, `a {x`, and a text with two bindings.
   - Fixture `basics/text-binding-forms` (element / hydrate / server): `{!flag}` and `{product . name}`
     beside an element sibling; both must get `<!--jc:…/tN-->` and `adoptText(…, '…/tN')`.
   - Fixture `async/async-among-dynamic` (the P2 probe): hydrate has `validations: []` and one `STATIC`
     for the group; also a forEach item variant.
   - Fixture `headless/instance-loose-text`: `<jay:x>text {v} <b/></jay:x>` wraps; three targets.
   - Validation test: loose body text reports the Q4 message.
   - Add the three fixtures to the DL#243 alignment block in `generate-server-element.test.ts`.
2. **P1**: grammar rule, `parseTextBindingPaths`, the three callers. Regenerate
   `expression-parser.cjs`.
3. **P2**: the async rule in both loops.
4. **P3**: the validation; agent-kit designer note in `jay-html-template-syntax.md`.
5. **Smoke**:
   - `/text-adoption/`: cases for `{!flag}` and `{item . name}` (update after toggle).
   - `/async-data/`: an interactive `if` and dynamic text beside the async group, toggled after
     resolve. The Playwright hydration block checks for no `[jay hydration]` warnings.
6. Run all suites and the smoke test (dev and prod); record results here.

## Verification

- The new fixtures and unit tests pass; the alignment test covers them.
- Smoke `/text-adoption/` and `/async-data/` update correctly after hydration in dev and prod, with no
  hydration warnings.
- A page with loose body text fails `jay-stack validate` with the Q4 message.

## Implementation Results

**Before → after.**

| Item | Before (✅ executed)                                                           | After                                            |
| ---- | ------------------------------------------------------------------------------ | ------------------------------------------------ |
| P1   | 4 of 11 `textHasInteractiveBindings` cases wrong (`{!flag}`, `{a . b}`, `{.}`) | 11/11; fixture texts get `jc:…/tN` + `adoptText` |
| P2   | hydrate validation `the data field [message] not found in Jay data`            | `validations: []`; one `STATIC` per async group  |
| P3   | loose body text silently dropped on all targets                                | parse validation with the Q4 message             |

**Shipped.**

- Grammar: `textBindingPaths` start rule (`expression-parser.pegjs`, `build:pegjs`); `parseTextBindingPaths`
  in `expression-compiler.ts`.
- `textHasInteractiveBindings` (`jay-html-compiler-phase.ts`) and `textCoordinate`
  (`jay-html-compiler-shared.ts`) use it; `.` and `$parent` roots are interactive.
- Hydrate: `renderAsyncGroupPosition` in both `adoptDynamicElement` loops (main and forEach item).
- Parser: `validateLooseBodyText` in `parseJayFile`; designer note in `jay-html-template-syntax.md`.
- Fixtures: `basics/text-binding-forms`, `async/async-among-dynamic`, `contracts/headless-instance-loose-text`
  on element / hydrate / server, all three in the DL#243 alignment block; phase unit tests; parse test.
- Smoke: `/text-adoption/` cases `c-bang` and `c-spaced-dot`; `/async-data/` gains an `if`, dynamic text
  and a button beside a second async group, with a Playwright hydration block (dev and prod).

**Tests.** compiler-jay-html 836, dev-server 820, stack-cli 232, stack-server-runtime 205, runtime 321,
secure 106, compiler-jay-stack 73, component 61, rollup-plugin 47, stack-client-runtime 35, fake-shop 9,
design-system-demo 9; smoke 126/126. Type check clean.

**Deviations.**

1. **`findHtmlStringBindings` keeps its regex.** It only locates `{…}` spans (same as the grammar) and
   already resolves each through `parseAccessor`. Its raw binding string is also compared with the text in
   the sole-child checks, so joined paths would reject `{ content }`.
2. **`{ ! flag }` is not a binding.** The grammar allows no space after `!`; the rule mirrors it, so such
   text classifies as static, the same as the text compiler's parse failure.
3. **forEach-item async is server-broken, deferred (own DL).** The server's forEach item body renders
   `when-*` children inline (no `jay-async` wrapper, no `onAsync`; `{.}` prints the item), and a per-item
   group would repeat one `jay-async="p:pending"` id that the swap script's `querySelector` cannot target.
   The hydrate rule is applied in both loops; the fixture covers the main loop only.
4. **Element target: bindings inside `when-loading` do not type-check** (`pending(...)` has no type
   parameter, `vs` is `never`). Pre-existing; the fixture's loading text is static.
5. **The pending wrapper is a `<div>`.** An async group inside phrasing content (`<p>`) breaks the DOM
   (the parser closes the `<p>`). The smoke case uses a `<div>`. Candidate validation, not done here.
6. **DL#243 dev-server SSR fixtures were wrong at commit.** A prettier pass after the test run moved
   `<!--jc:…-->` comments onto their own lines; `normalizeHtml` turns that newline into a space, so 9
   fixtures failed. Regenerated with `UPDATE_FIXTURES=1`, and `dev-server/test/**/expected-ssr.html` added
   to `.prettierignore`.
7. **`examples/jay/scrum-board` `definitions` is flaky** (`failed to find exported member TaskViewState`):
   3 of 6 runs fail with the HEAD compiler too. Pre-existing; not touched.
