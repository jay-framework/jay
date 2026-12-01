# Design Log #250 — Compiler string literal escaping

**Status:** [Implemented]

## Decisions for the Implementer (TL;DR)

1. **One module, two helpers, one rule.** Both helpers live in `lib/jay-target/jay-html-compiler-shared.ts`:
   - `escapeForGrammar(text)` is for text that the **expression grammar parses**. It escapes only `\` (first), `'` and `` ` ``. Whitespace must stay raw, because the grammar collapses it (`_` + `renderText`, `expression-parser.pegjs:395-398`, `:427-430`; `string` rule `:722`). Today `"first line⏎   second line"` becomes `'first line second line'`, and a fixture locks that in. Pre-escaping `\n` would change this output.
   - `escapeForJsString(text)` (existing, `:69`) is for text written **directly into a JS `'…'` literal, without the grammar**: SSR static attributes, `server.ts:429…735`. It escapes `\ ' \n \r` and adds U+2028/U+2029.
   - **Rule:** grammar input → `escapeForGrammar`; direct literal → `escapeForJsString`.
   - Removed: `textEscape` (`shared.ts:47`), its React copy (`react.ts:80`), the inline cssText replace (`jay-html-compiler.ts:196`) and the `'`-only replace in `getFallbackForRule` (`expression-compiler.ts:352`).
2. **Both escapes work in both quoting contexts the grammar emits.** `\'` and `` \` `` are valid in `'…'` and in `` `…` `` literals.
3. **Keep the single-quote output style** that the jay targets and all existing fixtures use. Do not switch to `JSON.stringify`: it would churn hundreds of fixtures for no gain.
4. **Escape at the call site, before the grammar.** The `template` rule (`pegjs:433`) wraps raw text in quotes and relies on callers to pre-escape it. That contract is kept, and the call sites that skip it are fixed: component props, `PROPERTY` attributes, mixed attribute templates, and React props and attributes. Moving escaping into the grammar is a follow-up candidate (Trade-offs).
   **Local exception — `styleValueContent`** (`pegjs:207-229`). Here `'` is _syntax_: the `quotedString` rule (`:237-239`) keeps the quotes of a CSS string (`'Open Sans'`), and the rule then wraps the value in `'…'` (`:216`) or a backtick template (`:225-226`). Pre-escaping cannot work, because an escaped quote would no longer parse as a CSS string. Inside the grammar, `styleValueContent` therefore applies the same `\ ' `` ` ``escape to the static text it emits (the `renderText(...)` results at `:215` and `:225-226`). This is reached only via `parseStyleDeclarations` (`jay-html-compiler.ts:192`), which serves the element and hydrate targets. SSR renders dynamic style through the `template` rule and is already correct (✅`` `font-family: \'Open Sans\'; color: ${vs.title}` ``). React dynamic style is out of scope (decision 6).
5. **SSR static attributes are HTML values inside a JS literal.** HTML-escape `&` and `"` first, then apply `escapeForJsString`. The composition is the helper `escapeStaticAttrForJs`. SSR static **text** is already HTML-correct, because it writes the source text with entities intact (✅ verified: `w('use &lt;b&gt; for bold &amp; more')`). It only needs `escapeForGrammar`.
6. **React:**
   - JSX `attr='…'` does not process backslash escapes, but it **does decode HTML entities**. The parser has already decoded the value once, so a value that still contains `&name;` would be decoded a second time (✅ `data-amp="a &amp;amp; b"` → `data-amp='a &amp; b'` → `a & b`).
   - **Rule:** a static value containing `'` or `&` becomes `attr={JSON.stringify(raw)}` (`react.ts:157-158`; today that branch fires on `'` only and builds `{"${raw}"}` by hand). Every other static value stays `attr='raw'`, where `\` and `"` are literal (✅ `data-path='C:\dir'`, `data-quote='say "hi"'`).
   - Mixed attribute templates use `escapeForGrammar`.
   - Props are emitted as JS literals (`text={'…'}`), so they use `escapeForGrammar`.
   - JSX text is raw (`reactTemplate`, `pegjs:393-413`), so the `textEscape` at `react.ts:275` is **removed**. React text uses the **raw** source (entities intact), so JSX decodes it once, which is correct (✅ `use &lt;b&gt; for bold &amp; more`). See Q3 for the known limit.
   - React **dynamic style** bindings are not supported (`inlineStyleToReact` emits `color: "{title"`). This is a pre-existing gap, out of scope, and left as a follow-up. That is why the style fixture is not run for React. The basics React fixture deliberately keeps the existing kebab-case key `style={{"font-family": "'Open Sans'"}}` (camelCasing React style keys is out of scope).
7. **Compiler-internal identifiers are out of scope** (refs, coordinates, trackBy, tag names, import paths; §3). Q4 tracks them.
8. **jay-feedback: neither.** No validation, since an apostrophe is legitimate content and the bug is the compiler's. No agent-kit guide, since nothing changes for template authors.

## Background

jay-html values (text, attribute values, component props) are compiled into JS for five targets: element (`jay-html-compiler.ts`), hydrate (`jay-html-compiler-hydrate.ts`), SSR (`jay-html-compiler-server.ts`), sandbox bridge (`jay-html-compiler-bridge.ts`) and React (`jay-html-compiler-react.ts`). Most static values go through the expression grammar's `template` rule. It emits `'` + text + `'`, or a template literal when bindings are mixed in.

## Problem

A value containing `'` breaks the generated code. For example, `<jay:Card heading="the product's">` compiles to `({heading: 'the product's'})`. The reproduction tests (all red, `string literal escaping (DL#250)`) show five defects:

| #   | Defect                                                                                                                                                                                                               | Targets                                                                                              | Effect                                               |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| D1  | Component prop value not pre-escaped (`renderChildCompProps`, `jay-html-compiler.ts:469`; React `:221`)                                                                                                              | element, hydrate, bridge, React                                                                      | **does not compile**                                 |
| D2  | `PROPERTY` attributes (e.g. `input value`) not pre-escaped (`jay-html-compiler.ts:232`, `:297`)                                                                                                                      | element. Hydrate emits no static attributes on adopted elements (✅ verified with a ref'd `<input>`) | **does not compile**                                 |
| D3  | `textEscape` escapes only `'`                                                                                                                                                                                        | all jay targets                                                                                      | `\` silently dropped (`'a \ b'` evaluates to `a  b`) |
| D4  | SSR static attribute writes a raw `"` inside `attr="…"` (`server.ts:429…`); React's `{"…"}` branch writes a raw `"` and `\` (`react.ts:158`); a decoded `&amp;` is re-decoded by the browser (SSR) or by JSX (React) | SSR, React                                                                                           | broken HTML / **does not compile** / value changed   |
| D5  | `` ` `` in a mixed template (`data-label="{title}`s"`) terminates the template literal                                                                                                                               | element, hydrate, SSR, React                                                                         | **does not compile**                                 |
| D6  | Quoted CSS string in a dynamic style (`style="font-family: 'Open Sans'; color: {title}"`) is wrapped in `'…'` → `fontFamily: ''Open Sans''` (`pegjs:216`)                                                            | element, hydrate                                                                                     | **does not compile**                                 |

## Prior Art / Adjacent Mechanisms

- **`escapeForJsString`** (`shared.ts:69`) is correct for direct literals. Only SSR uses it today. It is kept for that path.
- **`textEscape`** (`shared.ts:47`, React copy `:80`), the **cssText replace** (`jay-html-compiler.ts:196`) and **`getFallbackForRule`** (`expression-compiler.ts:352`, which writes `'[INVALID: …]'` at `:361` and `:367`) are three partial copies of a grammar pre-escape that handle only `'`. They are replaced by `escapeForGrammar`. The fallback is only reachable alongside a validation error, so it has no fixture.
- **`JSON.stringify`** produces a correct double-quoted literal. It is used only for React's `{"…"}` form.
- **`escapeAttr` / `escapeHtml`** (`runtime/ssr-runtime/lib/escape.ts`) are the runtime HTML escapers for dynamic SSR values. The compile-time static-attribute escape (D4) must match their semantics for `&` and `"`.
- **DL#133** (HTML entities): the parser decodes entities in attribute values (`&quot;` → `"`). That constrains SSR attributes, which must re-encode. Text stays raw on SSR.
- **DL#242** fixed the same class of bug ("which phase escapes") for slow-phase values. The rule carries over: escape once, where the value enters a quoting context.

## Questions and Answers

**Q1: Does `JSON.stringify` or an existing helper suffice (null hypothesis)?**
A: Almost. `escapeForJsString` is right for direct literals, but it is wrong for grammar input, because escaping `\n` defeats the whitespace collapse. Hence one small new function, `escapeForGrammar`, plus the `escapeStaticAttrForJs` composition. No new module.

**Q2: Keep the single-quoted output style?**
A: Yes, to avoid fixture churn. React's `{"…"}` uses `JSON.stringify`.

**Q3: Why does React JSX text lose `\`?**
A: Closed. `reactTemplate` (`pegjs:393-413`) emits raw JSX text, so applying `textEscape` at `react.ts:275` is wrong. Drop it.
_Known limit:_ JSX text decodes entities. It is correct today only because React text uses the raw source. If a future change fed it parser-decoded text (as attributes are), every `&name;` would be decoded twice. A comment at `react.ts:275` should record this.

**Q4: Should compiler-internal values (ref names, trackBy) go through a helper or a validation?**
A: Open. In practice they are identifiers or paths. Recommendation: out of scope; add a validation if one is ever seen with a quote.

**Q5: Does SSR static text need HTML re-encoding?**
A: No (✅ verified). `server.ts:92-96`, `:513` and `:582` write the source text with its entities intact. The fixture `use &lt;b&gt; for bold &amp; more` locks this in.

## Design

### 1. Helpers (`lib/jay-target/jay-html-compiler-shared.ts`)

```ts
/** Pre-escape text the expression grammar wraps in '…' or `…`. Whitespace stays raw (the grammar collapses it). */
export function escapeForGrammar(text: string): string; // \ first, then ' `

/** Escape text written directly (no grammar) into a JS '…' literal. */
export function escapeForJsString(text: string): string; // \ first, then ' \n \r \u2028 \u2029

/** SSR static attribute value inside `attr="…"` inside a JS '…' literal. */
export function escapeStaticAttrForJs(value: string): string; // & → &amp;, " → &quot;, then escapeForJsString
```

### 2. Interpolation sites — user-authored values (fix)

| Site                                                                     | Value                                                                          | Change                                                                                                                               |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `jay-html-compiler.ts:153`                                               | static text (element, bridge)                                                  | `textEscape` → `escapeForGrammar`; `decodeHtmlEntities` runs **first**, then the escape (order kept)                                 |
| `jay-html-compiler.ts:196`                                               | style cssText                                                                  | inline replace → `escapeForGrammar`                                                                                                  |
| `jay-html-compiler.ts:232`, `:297`                                       | `PROPERTY` attrs                                                               | **add** `escapeForGrammar` (D2)                                                                                                      |
| `jay-html-compiler.ts:252`, `:321`                                       | plain/mixed attributes                                                         | `textEscape` → `escapeForGrammar`                                                                                                    |
| `jay-html-compiler.ts:469`, `:499`                                       | component props (element; hydrate `:566`/`:893`; bridge `:54`)                 | **add** `escapeForGrammar(rawValue)` before `parseComponentPropExpression` (D1); `coerceStaticComponentProp` keeps the **raw** value |
| `jay-html-compiler.ts:1189`                                              | `<style>` text                                                                 | `escapeForGrammar`                                                                                                                   |
| `jay-html-compiler-hydrate.ts:1027`, `:1041`, `:1240`                    | text                                                                           | `escapeForGrammar`                                                                                                                   |
| `jay-html-compiler-server.ts:88,96,448,465,513,582,708,724,802,818,1051` | text / templates (`:448` and `:708` are the dynamic `class`/`style` templates) | every `textEscape` there → `escapeForGrammar`                                                                                        |
| `jay-html-compiler-server.ts:419`, `:677`                                | mixed attribute template                                                       | **add** `escapeForGrammar` (D5)                                                                                                      |
| `jay-html-compiler-server.ts:429,443,460,477,686,703,719,735`            | static attrs (no grammar)                                                      | `escapeForJsString` → `escapeStaticAttrForJs` (D4)                                                                                   |
| `jay-html-compiler-react.ts:151`                                         | React mixed-template attrs                                                     | **add** `escapeForGrammar` (D5)                                                                                                      |
| `jay-html-compiler-react.ts:157-162`                                     | React static attr containing `'` or `&`                                        | `{JSON.stringify(raw)}`; other static values stay `attr='raw'` (D4)                                                                  |
| `expression-parser.pegjs:207-229` (`styleValueContent`)                  | static text of a dynamic style value                                           | **in-grammar** `\ ' `` ` `` escape of the emitted `renderText(...)` (decision 4 exception, D6); regenerate `expression-parser.cjs`   |
| `jay-html-compiler-react.ts:221`                                         | React props                                                                    | **add** `escapeForGrammar` (D1)                                                                                                      |
| `jay-html-compiler-react.ts:275`                                         | JSX text                                                                       | **remove** `textEscape` (Q3)                                                                                                         |
| `expressions/expression-compiler.ts:352` (`:361`, `:367`)                | `[INVALID: …]` fallback                                                        | `'`-only replace → `escapeForGrammar`                                                                                                |

`jay-html-compiler.ts:492` (re-quoting a numeric string prop) handles digits only and needs no change.

### 3. Interpolation sites — compiler-internal identifiers (no change)

`jay-html-compiler.ts:587,611` (tag), `:811`, `bridge.ts:75` and `hydrate.ts:536` (trackBy), `hydrate.ts:246,511` (tag), `hydrate.ts:739,780-794,874,955` and `jay-html-compiler.ts:1048-1056,1685` (coordinates/free refs), `server.ts:250,616,866,1024`, `jay-html-compile-refs.ts:704-785` and `react.ts:197,258` (ref names), `pegjs:257-318` (class names: `classNameChunk` is `[_a-zA-Z0-9-]+`, `pegjs:306-307`, so a `'` in `class` is a parse validation error, reported with the message at `expression-compiler.ts:276`), `contract/*`, `action/*`.

### 4. One value, traced

`heading="the product's \ path"` → `renderChildCompProps` reads `rawValue` (`:466`) → `coerceStaticComponentProp(rawValue)` (string prop, so no coercion) → `parseComponentPropExpression(escapeForGrammar(rawValue))` → `template` (`pegjs:433`) wraps the result → `({heading: 'the product\'s \\ path'})`, which evaluates to the authored text.

## Implementation Plan

1. Add `escapeForGrammar` and `escapeStaticAttrForJs`, extend `escapeForJsString` with U+2028/U+2029, and add unit cases for each helper (full `toEqual`).
2. Switch every §2 site; delete both `textEscape` copies.
3. React: remove the text escape, and switch the `'`-branch to `JSON.stringify`.
4. Turn the DL#250 tests green, then run the full compiler-jay-html `yarn test`. A changed existing fixture must contain `\` or `` ` ``; review each one by hand.
5. Add a `## Unreleased` CHANGELOG entry for `compiler-jay-html` (no version bump).

## Examples

✅ `({heading: 'the product\'s \\ path'})`, ``da(vs => `${vs.title}\`s label`)``, `w(' data-quote="say &quot;hi&quot;"')`, `alt={"the product's \\ \"image\""}`, `data-path='C:\dir'` (JSX)
❌ `({heading: 'the product's \ path'})`, `` `${vs.title}`s label` ``, `w(' data-quote="say "hi""')`

## Trade-offs

- **Pre-escape at call sites vs. escaping in the grammar.** Escaping in the grammar, where it emits the quotes, is the more principled root fix: a call site could never forget it. But it changes the contract for ~25 callers at once, needs the parser regenerated, and risks double escaping. This log completes the existing contract instead, and leaves the grammar move as a follow-up.
- **Two helpers, not one.** The grammar's whitespace collapse forces the split. A single helper that escaped `\n` before the grammar would change today's output.
- **Escaping `` ` `` inside `'…'` literals too** adds a harmless backslash in rare text. In exchange, one grammar helper is correct for both quoting contexts.
- **Multi-line static attributes differ by target.** The element target collapses them (`title: 'first line second line'`, the grammar's whitespace collapse), while SSR keeps the newline (`title="first line\n        second line"`, no grammar). That is a pre-existing difference in whitespace handling, not in escaping, so it is out of scope. Both behaviours are locked by the fixture.
- **`${` is not escaped.** The grammar never passes an authored `{` through as static text (`string` excludes `{}`, `pegjs:722`), so `${` cannot come from authored text. Escaping it would only be defensive.

## Verification Criteria

- [x] The `string literal escaping (DL#250)` tests pass in `generate-element`, `generate-element-hydrate`, `generate-server-element`, `generate-element-sandbox` and `generate-react-element`. Fixtures:
  - `basics/string-literal-escaping`: quotes, backslashes, multi-line text and attribute, backtick template, entity text, `\`-only and `"`-only static attrs
  - `basics/style-with-quoted-static-part` (element, hydrate, SSR; the SSR test is a passing guard)
  - mixed `PROPERTY` (`value="{title}'s \ v"`), mixed text with a backtick, and `data-amp="a &amp;amp; b"`, all in the basics fixture
  - `contracts/headless-prop-with-quote` (element, hydrate, React)
  - `components/prop-with-quote`
- [x] The full compiler-jay-html suite is green, with no unreviewed fixture changes.
- [x] `grep -rn textEscape lib` is empty.
- [x] `yarn confirm` passes.

## Implementation Results

Implemented as designed, with the following deviations.

### Deviations

1. **Helpers live in a leaf module.** They are in `lib/jay-target/string-literal-escaping.ts` and re-exported from `jay-html-compiler-shared.ts`, not defined there. `expression-compiler.ts` (for the `[INVALID: …]` fallback) needs `escapeForGrammar`, and `jay-html-compiler-shared.ts` already imports `expression-compiler.ts`, so defining them there would have created an import cycle.
2. **Direct-literal CSS uses `escapeForJsString`.** §2 said `escapeForGrammar`, but static `cssText` (`jay-html-compiler.ts:196`) and `<style>` element text (`jay-html-compiler.ts:1195`, `server.ts:88`) are written straight into a `'…'` literal without the grammar. By the TL;DR rule they take `escapeForJsString`, which also escapes newlines. No fixture changed.
3. **`unescapeBackslash` removed** (`expression-compiler.ts`, applied to React text only). It existed to undo the React `textEscape`. With raw JSX text (Q3) it ate authored backslashes (`\ ` → ` `). This site was not listed in §2.
4. **React static attributes** keep the grammar's (unescaped) rendering of a static value, so whitespace still collapses and `\` / `"` stay literal in `attr='…'`. Only mixed templates are parsed from the `escapeForGrammar` input. This is new private code in `react.ts`: `renderReactPropertyAttribute`, `isStaticStringLiteral` and `renderReactStaticAttribute`.
5. **One existing assertion changed**, and the change is correct. `expression-compiler.unit.test.ts` › _handles URLs with special characters in quotes_ asserted `toContain("url('/images/…')")` on a generated literal, which was the unescaped, invalid form. It is now an exact `toEqual("'url(\\'/images/…\\') lightgray 50% / cover no-repeat'")`. This also removes a `toContain` on code.

6. **Type-check adjustments to the new DL#250 fixtures only.** The fixtures are type-checked, so:
   - the basics fixture uses `style="font: 12px 'Open Sans';"` instead of `font-family`. The React target's existing kebab-case style keys (`"font-family"`) are not valid TS, which is out of scope, so clarification (b) in decision 6 no longer applies. The `'Open Sans'` quoting is still covered.
   - the new bridge fixture got the existing `// @ts-expect-error Cannot find module` convention for its `?jay-workerSandbox` import.
   - the headless React fixture got a `// @ts-expect-error` for `jay2React(() => card)`, because headless components are not typed for the React target (pre-existing).

   None of these changes any expected output.

No existing fixture file changed.

### Tests

- compiler-jay-html: 819/819 passed (4 skipped).
- The DL#250 reproduction tests (14) and the new helper unit tests (`test/jay-target/string-literal-escaping.test.ts`, 5) all pass.
- `grep -rn textEscape lib` is empty.
- `yarn confirm` (jay root): green (build, type-check, all package tests, format).
- A `## Unreleased` CHANGELOG entry was added for `compiler-jay-html`. No version change.

### Code review round 1 — changes

1. **React static style** (`inlineStyleToReact`, `react.ts:62-74`) wrote each value as `"${value}"`, so `style='font: 12px "Open Sans"'` did not compile and `\` was lost. Each value is now emitted as `JSON.stringify(value)`, which is byte-identical for values with no `"` or `\`. A red-first fixture case was added: `<p style='font: 12px "Open Sans"; quotes: "\201C"'>`, with React expected `{font: "12px \"Open Sans\"",quotes: "\"\\201C\""}`. Element and SSR were already correct.
2. **`[INVALID]` fallback escaped twice.** Grammar input is already pre-escaped, and `getFallbackForRule` escaped it again. It now escapes only for the rules whose input arrives raw (`reactDynamicText`, `templateParts`), via `escapeFallbackText`. Two unit tests were added in `expression-compiler.unit.test.ts`. The exactly-once test was confirmed red against the previous code.
3. **No duplicate escaper in the grammar.** `escapeForGrammar` is injected through the parser options (like `cx` / `ba`) in `doParse`, and `styleValueContent` calls it. The grammar-local copy is gone.
4. **Single parse for React attributes.** `renderReactPropertyAttribute` decides static vs. dynamic from the raw value (`isStaticValue`: no `{`), then parses once.
5. CHANGELOG and index markdown repaired: a double-backtick span for the backtick example, and spacing restored.

### Follow-ups (out of scope, pre-existing)

- **React `<style>` element text** is emitted as JSX text, so CSS braces (`a { … }`) would be read as JSX expressions. React has no `<style>` handling, and fixing it is not a small change.
- **React dynamic style bindings** are unsupported (`inlineStyleToReact` emits `color: "{title"`), and React keeps kebab-case style keys (`"font-family"`), which are not valid TS.
- **SSR throws `doParse is not a function`** on an invalid binding in an attribute, instead of reporting a validation.

### Tests (after round 1)

- compiler-jay-html: 821/821 passed (4 skipped).
- `yarn confirm` (jay root): green.
