# 253 — Server target: invalid binding expressions become validations, not a TypeError

**Status:** [Implemented]
**Package:** `@jay-framework/compiler-jay-html` (server target only)

## Decisions for the Implementer (TL;DR)

1. **Generalize the DL#193 tagged-error mechanism.** Introduce `ServerTargetValidationError extends Error` carrying `validations: string[]`. `UnsupportedServerParentBindingError` becomes a subclass (same message, same behaviour). The catch in `generateServerElementFile` (✅ `jay-html-compiler-server.ts:1164-1170`) catches the base class and returns `new WithValidations('', e.validations)`, **replacing** today's hard-coded `[UNSUPPORTED_TARGET_PARENT_MESSAGE]` (✅ `:1168`).
2. **Throw only on a real grammar failure, never on other fragment validations.** A successful parse can still carry non-parse validations, e.g. `the data field [x] not found in Jay data` from `Variables.resolveAccessor` (✅ `expression-compiler.ts:188`). Those keep today's server behaviour (rendered output, validation dropped) and are **out of scope** (see pre-mortem). Detection is structural: a new private `doServerParse` calls `parse(...)` directly and, in its `catch`, throws `ServerExpressionParseError` **only when the caught error is the PEG syntax error** (`e.name === 'SyntaxError'`: the generated `expression-parser.cjs` builds `peg$SyntaxError` and sets `this.name = "SyntaxError"`, ✅ `expression-parser.cjs:15-27`); any other error is rethrown unchanged, so a compiler bug is never reported as an invalid expression. It never returns a fallback.
3. **Server parse choke points use `doServerParse`:** `parseServerTemplateExpression`, a new `parseServerTargetCondition`, and a new `parseServerClassExpression`. **`parseServerCondition` is left unchanged** (non-throwing, `doParse`, validations threaded): the hydrate target calls it (✅ `jay-html-compiler-hydrate.ts:29` import, `:289` in the DL#144 non-interactive conditional, validations threaded at `:301`) and has no catch, so a throwing version would turn an invalid hydrate `if` into an uncaught exception. Only the server target's three condition sites (`:140`, `:345`, `:411`) switch to `parseServerTargetCondition`; after the change the server file no longer imports `parseServerCondition`.
4. **Message parity by calling the element target's own parse, not by re-deriving it.** Every server choke point takes a **required** `elementParse: ElementParse` thunk, where `type ElementParse = () => string[]`: it returns the validations of the element target's own public parse call, written exactly as the element target writes it, e.g. `() => parseBooleanAttributeExpression(attrValue, variables).validations`. On server parse failure, `doServerParse` runs the thunk. If the list is non-empty, that is the thrown list. Otherwise the server's own message is used. The thunk runs only on the failure path. Style is the one exception: `parseStyleDeclarations` is declared to return `StyleDeclarations` (✅ `expression-compiler.ts:626-631`), which has no `validations` field, but on failure it returns the `styleDeclarations` fallback `RenderFragment` (✅ `:395-396`). Its thunk is `() => validationsOf(parseStyleDeclarations(attrValue, variables))`, where the small typed helper `validationsOf(result: unknown): string[]` returns `result.validations` when `result instanceof RenderFragment`, else `[]`. (An earlier `() => { validations?: string[] }` type was a TS weak type and rejected `StyleDeclarations` with TS2559; the `string[]` shape plus `validationsOf` was type-checked with `tsc --strict`.)
5. **Attribute thunks are chosen in one place.** A new server-file helper `elementParseForAttribute(attrCanonical, attrValue, variables): ElementParse` mirrors the element `renderAttributes` branch order (✅ `jay-html-compiler.ts:226-252`). All attribute sites use it, including the pre-scan `hasDynamicAttributeBindings`. The pre-scan runs **before** the render (✅ `:592` before `:608`, `:845` before `:859`), so its message is the one reported. With the shared helper it is the same message the render sites would produce.
6. **First error wins on the server target** (a throw aborts the render). This now also applies to **`if` conditions** (✅ `:140`, `:345`). The element target compiles the same file in the same build and reports every error.
7. **The fallback shape bug disappears instead of being patched.** `doServerParse` never returns a fallback, so `parseServerTemplateExpression` only ever destructures a successful tuple. The `template` fallback in `getFallbackForRule` (✅ `:399-401`) is not changed: no remaining caller reaches it (✅ the only `'template'` start-rule caller is `expression-compiler.ts:575`).
8. **In scope:** template expressions (attributes, style, properties, text), `class` expressions, `if` conditions, boolean attributes and boolean properties (`checked`) (✅ server `:411` handles both through `isBooleanMapping`, `:1031-1033`). The condition, boolean-attribute and boolean-property fixtures use `title ==`, which fails the `condition` grammar; `title ^= 'x'` is a valid startsWith condition and is used only for the template, `class` and style fixtures. **Out of scope:** unknown-field and other non-parse validations on the server; React/element/hydrate targets.
9. **Feedback loop:** neither (see the last section).
10. No version bumps. Planned tests use `toEqual` / `toMatch` / `toHaveLength` only, never `toContain`.

## Background

The jay-html compiler has several targets: element (client), hydrate, server (SSR, `jay-html-compiler-server.ts`) and React. Expressions are parsed by a PEG grammar through one helper, `doParse` (✅ `expression-compiler.ts:407-433`). On a grammar failure, `doParse` builds `Failed to parse expression [<expr>]: <peg message><help(startRule)>\nSee: agent-kit/designer/jay-html-template-syntax.md` (✅ `:427-429`) and returns a per-rule fallback with that message in `validations` (✅ `:432`, `getFallbackForRule` at `:346`). The element target passes fragment validations up to `WithValidations`.

## Problem

On the server target, `<div data-x="{title ^= 'x'}">` throws
`TypeError: doParse is not a function or its return value is not iterable`. This already happens on `main`.

Cause (✅ verified):

- The `template` rule returns a tuple `[fragment, isDynamic]` on success, but its fallback is a bare `RenderFragment` (✅ `:399-401`).
- `parseServerTemplateExpression` always destructures the result as a tuple (✅ `expression-compiler.ts:575`), which throws the TypeError.

Even with the shape fixed, the message would be lost. Server render sites wrap only `fragment.rendered` in `w(...)` (✅ `jay-html-compiler-server.ts:82`). The template-expression sites are 11 render sites ✅ `:95, :419, :447, :464, :512, :582, :677, :707, :723, :801, :818` plus 2 pre-scan sites ✅ `:1045, :1051` (13 in all). The `class` sites read `classExpr.rendered` only (✅ `:433, :690, :1048`). The boolean site reads only `condExpr.rendered` and drops its validations (✅ `:411-416`), so `disabled="{title ==}"` (an incomplete comparison that fails the `condition` grammar) silently renders as `if (false)` today. Note that `title ^= 'x'` is **not** invalid here: the condition grammar accepts it as `startsWithCondition` (✅ `expressions/expression-parser.pegjs`, "startsWith comparison" rule) and renders `vs.title.startsWith('x')`; `^=` fails only the template, `class` and style rules.

## Prior Art / Adjacent Mechanisms

- **DL#193 (`$parent` on server).** Same root cause: **server `w()` sites drop fragment validations.** DL#193 throws `UnsupportedServerParentBindingError` from the parse choke points (✅ `expression-compiler.ts:552-577`, `guardServerParentBinding`) and converts it in one place (✅ `jay-html-compiler-server.ts:1164-1170`). This fix reuses that mechanism. The DL#193 doc comment at `expression-compiler.ts:546` says "~15 `w(...)` sites" (the count is 11 template render sites, 2 template pre-scan sites and 3 class sites). Reword it to "the template and class render sites", with no number.
- **Shared cause of the earlier parity mistakes (CLAUDE.md rule 5).** Earlier drafts of this log passed each site an `(element rule, element input)` pair, and the parity step called `doParse(input, rule)` itself. Review rounds 2, 3 and 4 each found a wrong pair: the text input without entity decoding, the boolean input without brace stripping, style sent to `dynamicAttribute` instead of `styleDeclarations`, and `checked` given `booleanAttribute` instead of `booleanProperty`. The shared cause is that the pair **re-derives by hand** what the element target does: its pre-processing (`textEscape`, `decodeHtmlEntities`, `toBooleanCondition`) and its rule choice. Every hand copy can drift. The redesign removes that obstacle: each site calls the element target's own public parse function (the thunk), so the element-side pre-processing and rule live in one place, the element wrapper.
- **Conditions** used to thread validations (✅ `:140-152`, `:345-346`). After this change that threading carries only non-parse validations. It stays, because unknown-field validations still flow there.
- **React target** appends validations to the fragment (✅ `expression-compiler.ts:457`). It keeps fragments, so it needs no throw.
- `doParse(..., throwOnError=true)` (✅ `:430-431`) throws a plain `Error` that looks the same as a compiler bug, so it can't be reused as-is. `doServerParse` shares the message builder with it: extract `buildParseFailureMessage(expression, startRule, error)` from `:427-429`.

## Q&A

- **Q: Why not make the fallback a tuple and thread validations through every `w()` site?** A: That means 11 template render sites, 2 pre-scan sites, 3 class sites and the boolean site across two parallel renderers, and every future site would have to remember it. DL#193 already chose not to repeat that kind of miss.
- **Q: Why not throw whenever `fragment.validations` is non-empty?** A: Successful parses also carry non-parse validations (✅ `:188`). Throwing on those would turn every unknown-field server file into `WithValidations('', …)`. Detecting failure in `catch` is exact.
- **Q: Does throwing from the pre-scan (`:1045`, `:1051`) cause a problem?** A: ✅ No. `hasDynamicAttributeBindings` is called only at `:592` and `:845`, both inside the render under the `generateServerElementFile` try.
- **Q: Which message wins for an invalid `style` attribute?** A: The pre-scan's. It runs first (✅ `:845` before `:859` → `:447`), and its `else` branch handles `style` with `parseServerTemplateExpression(textEscape(attrValue))` (✅ `:1050-1051`; it has no `style` branch). It gets its thunk from `elementParseForAttribute`, which returns `() => parseStyleDeclarations(attrValue, variables)` for `style`. That is the element's call: `renderAttributes` sends `style` to `renderStyleAttribute` (✅ element `:226-227` and `:282-283` → `:191-192`), which calls `parseStyleDeclarations` on the raw string, rule `styleDeclarations`, no `textEscape` (✅ `expression-compiler.ts:629-631`). So the `invalid-style-binding` `toEqual` can go green.
- **Q: Boolean attribute and `checked`?** A: The server `:411` branch covers both mapping kinds (✅ `isBooleanMapping`, `:1031-1033`; `checked` is `BOOLEAN_PROPERTY`, ✅ shared `:88`). The element target uses different wrappers: `parseBooleanPropertyExpression` for `BOOLEAN_PROPERTY` (✅ element `:237-240`, `:304`; rule `booleanProperty`, expr `:507-512`) and `parseBooleanAttributeExpression` for `BOOLEAN_ATTRIBUTE` (✅ element `:247`, `:314`; rule `booleanAttribute`). Both wrappers take the raw `attrValue` and strip the braces themselves through `toBooleanCondition` (✅ expr `:496-501`, `:507-512`). `elementParseForAttribute` picks the wrapper by `propertyMapping[attrCanonical].type` and passes the raw `attrValue`.
- **Q: Is the `if`-condition element call `parseCondition`?** A: Yes. ✅ element `:1330`, `parseCondition(condition, variables)`, rule `conditionFunc` (✅ expr `:443`).
- **Q: Does the element target emit exactly one message for one invalid expression?** A: ✅ Yes. Each fallback carries `[message]` (✅ `:351`), and the element sites keep it through `.map`. The committed red test also asserts `toHaveLength(1)` on the element side.
- **Q: Multiple errors?** A: The server reports the first. See Trade-offs.

## Design

### `expression-compiler.ts`

```ts
export class ServerTargetValidationError extends Error {
  constructor(readonly validations: string[]) {
    super(validations.join('\n'));
    this.name = 'ServerTargetValidationError';
  }
}
export class UnsupportedServerParentBindingError extends ServerTargetValidationError {
  constructor() {
    super([UNSUPPORTED_TARGET_PARENT_MESSAGE]);
    this.name = 'UnsupportedServerParentBindingError';
  }
}
export class ServerExpressionParseError extends ServerTargetValidationError {
  constructor(validations: string[]) {
    super(validations);
    this.name = 'ServerExpressionParseError';
  }
}

// Validations of the element target's own public parse call for the same binding (DL#253).
export type ElementParse = () => string[];

// parseStyleDeclarations is typed StyleDeclarations, but on a grammar failure doParse
// returns the styleDeclarations fallback RenderFragment, which carries the message (DL#253).
export function validationsOf(result: unknown): string[] {
  return result instanceof RenderFragment ? result.validations : [];
}

// Shared by doParse and doServerParse so both parse with identical options (DL#253).
function parseOptions(startRule: string, vars?: Variables) {
  return {
    vars,
    RenderFragment,
    none: Imports.none(),
    dt: Imports.for(Import.dynamicText),
    da: Imports.for(Import.dynamicAttribute),
    dp: Imports.for(Import.dynamicProperty),
    ba: Imports.for(Import.booleanAttribute),
    cx: Imports.for(Import.classNames),
    startRule,
  };
}

// Grammar failure only; never returns a fallback (DL#253).
function doServerParse(
  expression: string,
  startRule: string,
  elementParse: ElementParse,
  vars: Variables,
) {
  try {
    return parse(expression, parseOptions(startRule, vars));
  } catch (e) {
    if (!(e instanceof Error) || e.name !== 'SyntaxError') throw e; // not a grammar failure
    const elementValidations = elementParse();
    throw new ServerExpressionParseError(
      elementValidations.length > 0
        ? elementValidations
        : [buildParseFailureMessage(expression, startRule, e)],
    );
  }
}

export function parseServerTemplateExpression(
  expression: string,
  vars: Variables,
  elementParse: ElementParse,
): [RenderFragment, boolean] {
  const [fragment, isDynamic] = doServerParse(expression, 'template', elementParse, vars);
  return [guardServerParentBinding(fragment), isDynamic];
}

export function parseServerClassExpression(expression: string, vars: Variables): RenderFragment {
  return guardServerParentBinding(
    doServerParse(
      expression,
      'classExpression',
      () => parseClassExpression(expression, vars).validations,
      vars,
    ),
  );
}

// Unchanged: still used by the hydrate target, which threads validations and has no catch.
export function parseServerCondition(expression: string, vars: Variables): RenderFragment {
  return guardServerParentBinding(doParse(expression, 'condition', vars));
}

// Server target only (DL#253): throws ServerExpressionParseError on a grammar failure.
export function parseServerTargetCondition(
  expression: string,
  vars: Variables,
  elementParse: ElementParse,
): RenderFragment {
  return guardServerParentBinding(doServerParse(expression, 'condition', elementParse, vars));
}
```

### `jay-html-compiler-server.ts`

```ts
// Mirrors the element renderAttributes branch order (jay-html-compiler.ts:226-252) (DL#253).
function elementParseForAttribute(
  attrCanonical: string,
  attrValue: string,
  variables: Variables,
): ElementParse {
  const type = propertyMapping[attrCanonical]?.type;
  if (attrCanonical === 'style')
    return () => validationsOf(parseStyleDeclarations(attrValue, variables));
  if (attrCanonical === 'class')
    return () => parseClassExpression(attrValue, variables).validations;
  if (type === PROPERTY) return () => parsePropertyExpression(attrValue, variables).validations;
  if (type === BOOLEAN_PROPERTY)
    return () => parseBooleanPropertyExpression(attrValue, variables).validations;
  if (type === BOOLEAN_ATTRIBUTE)
    return () => parseBooleanAttributeExpression(attrValue, variables).validations;
  return () => parseAttributeExpression(textEscape(attrValue), variables).validations;
}
```

Site table (server site → element call it mirrors):

| Server site                                                                                              | Thunk                                                                                                                                      | Element call (✅ read)                                                   |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `:95`, `:512`, `:582`, `:818` (text nodes)                                                               | `() => parseTextExpression(textEscape(decodeHtmlEntities(text)), variables).validations`                                                   | element `:153`                                                           |
| `:801` (`data-jay-dynamic`)                                                                              | `() => parseTextExpression(textEscape(dataJayDynamic), variables).validations`                                                             | no element counterpart; hydrate `jay-html-compiler-hydrate.ts:1025-1027` |
| `:447`, `:707` (`style`)                                                                                 | `elementParseForAttribute` → `parseStyleDeclarations(attrValue)`                                                                           | element `:226-227` / `:282-283` → `renderStyleAttribute` `:191-192`      |
| `:464`, `:723` (other attrs)                                                                             | `elementParseForAttribute` → `parseAttributeExpression(textEscape(attrValue))`                                                             | element `:251-252`, `:320-321`                                           |
| `:419`, `:677` (property)                                                                                | `elementParseForAttribute` → `parsePropertyExpression(attrValue)`                                                                          | element `:232`, `:297`                                                   |
| `:411` (boolean attribute / boolean property; server rule `condition`; via `parseServerTargetCondition`) | `elementParseForAttribute` → `parseBooleanAttributeExpression(attrValue)` or `parseBooleanPropertyExpression(attrValue)` (raw `attrValue`) | element `:247`, `:314` / `:239`, `:304`                                  |
| `:1045`, `:1051` (pre-scan)                                                                              | `elementParseForAttribute(attrCanonical, attrValue, variables)` (style, property, other)                                                   | as the matching row above                                                |
| `:433`, `:690`, `:1048` (`class`)                                                                        | built into `parseServerClassExpression`                                                                                                    | element `:229`, `:292`                                                   |
| `:140`, `:345` (`if`; via `parseServerTargetCondition`)                                                  | `() => parseCondition(condition, variables).validations`                                                                                   | element `:1330`                                                          |
| hydrate `:289` (DL#144 non-interactive `if`)                                                             | **none — keeps `parseServerCondition`, unchanged**                                                                                         | n/a; regression test in step 2                                           |

Notes:

- The async text sites `:512` and `:582` need no special handling: they call `parseServerTemplateExpression`, the shared choke point, like `:95`/`:818`.
- `decodeHtmlEntities` comes from `jay-html-compiler-shared.ts:51`, the module the server file already imports `textEscape` from. The thunk is built at the server call site, so `expression-compiler.ts` gains no new dependency. The server's rendered output is unchanged. Decoding happens only inside the thunk.
- The parse error is thrown before the `$parent` guard runs, so a broken expression reports its parse message rather than the unsupported-feature one.
- **Escaped quotes in messages.** The element target `textEscape`s attribute values before parsing (✅ element `:252, :321`), so its message reads `[{title ^= \'x\'}]`. The server copies that through the thunk. This is existing element behaviour and out of scope.
- `parseClassExpression` has no `$parent` guard today. Adding one in `parseServerClassExpression` is a small, intentional widening. ✅ `grep -rn 'class="[^"]*\$parent' test/fixtures` (in `packages/compiler/compiler-jay-html`) returns no matches. Step 4 re-runs it.
- Catch (✅ `:1164-1170`): `instanceof UnsupportedServerParentBindingError` becomes `instanceof ServerTargetValidationError`, and the return becomes `new WithValidations('', e.validations)`. Reword the comment at `:1165` to: "DL#193 / DL#253: server-unsupported bindings and invalid expressions throw a `ServerTargetValidationError` from the parse choke points, which covers all render sites uniformly."

## Implementation Plan

1. A red test is already committed (`test/jay-target/generate-server-element.test.ts`, "reports an invalid attribute binding as a validation instead of throwing"; fixture `test/fixtures/basics/invalid-attribute-binding/`).
2. Add red tests, one fixture each under `test/fixtures/basics/`. Each asserts: element `validations` `toHaveLength(1)` and `validations[0]` `toMatch(/^Failed to parse expression \[/)`; server `validations` `toEqual` element `validations` (exact parity); server `val` `toEqual('')`.
   - `invalid-text-binding`: `<div>{title ^= 'x'}</div>`
   - `invalid-text-binding-with-entity`: `<div>a &amp; {title ^= 'x'}</div>` (fails if the thunk skips `decodeHtmlEntities`: node-html-parser's `innerText` does not decode entities — checked, `<div>a &amp;amp; {x}</div>` gives `innerText` `"a &amp;amp; {x}"` — so an undecoded thunk reports `[a &amp; …]` instead of the element's `[a & …]`)
   - `invalid-style-binding`: `style="color: {title ^= 'x'}"` (fails if the pre-scan's thunk is not the `styleDeclarations` one)
   - `invalid-class-binding`: `class="{title ^= 'x'}"`
   - `invalid-property-binding`: `<input value="{title ^= 'x'}">` (`value` is a `PROPERTY` mapping in `propertyMapping`, so it reaches server `:419` and the `parsePropertyExpression` thunk)
   - `invalid-boolean-attribute-binding`: `disabled="{title ==}"`
   - `invalid-boolean-property-binding`: `<input type="checkbox" checked="{title ==}">` (fails if `checked` gets the boolean-attribute thunk)
   - `invalid-if-condition`: `if="title =="`
   - **Hydrate regression** (in `test/jay-target/generate-element-hydrate.test.ts`, named "reports an invalid non-interactive if condition as a validation without throwing"): fixture `basics/hydrate-invalid-non-interactive-condition/`, modeled on `basics/phase-aware-conditionals` (same contract shape: a slow `slowFlag` and an interactive `interactiveFlag`, so `context.interactivePaths.size > 0` and `:289` is reached). Body: `<div><span if="slowFlag ==">Slow</span><span if="interactiveFlag">Interactive</span></div>`. Asserts: `readFileAndGenerateElementHydrateFile` resolves (no throw); `validations` `toHaveLength(1)`; `validations[0]` `toMatch(/^Failed to parse expression \[slowFlag ==\]/)`. This is expected green before and after the change; it guards that hydrate keeps the non-throwing `parseServerCondition`.
3. **Unknown field stays out of scope:** add a test named "documents that the server drops unknown-field validations (follow-up target)" asserting that a server file binding an unknown field (fixture `basics/server-unknown-field-binding`, `<div data-x="{missing}">`) does **not** return `val: ''`. Its `val` equals the expected server fixture, hand-written from what the server renderer should emit for an unknown accessor, not copied from a run. Its `val` is also asserted `not.toEqual('')`. No assertion is made on its `validations`: asserting `toEqual([])` would pin the known drop (a false green), and the correct value (the element's unknown-field message) is out of scope here; see the pre-mortem follow-up.
4. Implement the error hierarchy, `buildParseFailureMessage`, `parseOptions` (extracted from `doParse` `:414-424`; `doParse` switches to it), `ElementParse`, `validationsOf`, `doServerParse` and the wrappers (plus `parseServerTargetCondition`; `parseServerCondition` untouched) in `expression-compiler.ts`. In `jay-html-compiler-server.ts`, change the `../expressions/expression-compiler` import to: drop `parseServerCondition` and `UnsupportedServerParentBindingError`; add `parseServerTargetCondition`, `parseServerClassExpression`, `ServerTargetValidationError`, `ElementParse` (type), `validationsOf`, `parseCondition`, `parseTextExpression`, `parseAttributeExpression`, `parsePropertyExpression`, `parseBooleanAttributeExpression`, `parseBooleanPropertyExpression`, `parseStyleDeclarations` (keep `parseClassExpression`, `parseServerTemplateExpression`, `toBooleanCondition`, `Variables`; drop `UNSUPPORTED_TARGET_PARENT_MESSAGE` if the catch no longer uses it). Add `decodeHtmlEntities` to the existing `./jay-html-compiler-shared` import, and `PROPERTY`, `BOOLEAN_PROPERTY`, `BOOLEAN_ATTRIBUTE`, `propertyMapping` from wherever `isBooleanMapping` already gets them (✅ shared `:88`) if not already imported. Add `elementParseForAttribute` and pass a thunk at every site in the table; swap the class sites (after re-running the `$parent` class grep); generalize the catch; reword the `:546` and `:1165` comments.
5. Run the existing server `$parent` tests unchanged (regression guard for the subclassing).
6. **Regression guard:** every existing server fixture test still asserts `validations` `toEqual([])` and its expected output, unchanged. Audit by grep, without editing.
7. `yarn confirm` in jay. Append Implementation Results, and set status `[Implemented]` here and in `index.md`.

## Examples

✅ After:

```
generateServerElementFile(<div data-x="{title ^= 'x'}">)
→ WithValidations('', [<the message parseAttributeExpression returns for the element target>])
```

❌ Before: `TypeError: doParse is not a function or its return value is not iterable`.
❌ Before (boolean): `disabled="{title ==}"` renders `if (false)` with no validation (expected after: one `Failed to parse expression [title ==]…` validation, equal to the element's).

## Trade-offs

| Option                                                       | Pro                                                                                                                                               | Con                                                                                                                                                                                                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tagged throw + element-parse thunk (chosen)**              | One catch; covers all present and future sites; mirrors DL#193; parity comes from the element's own call, so pre-processing and rule cannot drift | Server reports only the first error; control flow by exception; one extra argument per site; the server module depends on the element-side parse wrappers; style needs the `validationsOf` helper because its wrapper is typed `StyleDeclarations` |
| `(rule, input)` parity pair (earlier drafts)                 | No dependency on element wrappers                                                                                                                 | Re-derives element pre-processing by hand; wrong in three review rounds (see Prior Art)                                                                                                                                                            |
| Throw on any `fragment.validations`                          | No new parse helper                                                                                                                               | Changes unknown-field behaviour (output becomes `''`)                                                                                                                                                                                              |
| Tuple fallback + thread validations through every `w()` site | Reports all errors                                                                                                                                | 11 + 2 + 3 + 1 sites; easy to miss in new sites (the DL#193 failure mode)                                                                                                                                                                          |
| Server's own rule message (no parity)                        | No extra argument                                                                                                                                 | Message differs from the element target (no help text for `template`)                                                                                                                                                                              |

- **The thunk may add unknown-field validations.** If the grammars diverge so that the element rule parses where the server rule failed, the thunk's `validations` could be unknown-field messages rather than a parse message. They would still be thrown, as the element target would report them. The `toEqual` parity tests catch an unexpected case.
- The type check catches a **missing** thunk, not a **wrong** one. `elementParseForAttribute` concentrates the attribute choice in one function, and the per-kind fixtures in step 2 are the guard.

## Scope Pre-mortem

"It shipped and still broke because…"

- _a server site parses via another path that drops validations_ → audited: 11 template render sites, 2 template pre-scan sites, 3 class sites and 3 server condition sites (`:140`, `:345`, `:411`, via `parseServerTargetCondition`) all go through `doServerParse` (19 sites). The hydrate condition site (`jay-html-compiler-hydrate.ts:289`) deliberately keeps the non-throwing `parseServerCondition`. Step 2 covers each kind.
- _a template has several bad bindings_ → only the first one hit by render order is reported (the pre-scan sites `:1045, :1051` run first), since the first failure throws; fixtures use one bad binding each.
- _unknown-field bindings started returning `''`_ → prevented by Decision 2; step 3 is the guard. **Follow-up (separate log):** the server target still drops non-parse validations; step 3 deliberately does not assert the server's unknown-field `validations` (a `toEqual([])` would pin this bug). The follow-up log adds the parity assertion.
- _the `$parent` tests changed message_ → the subclass keeps the identical message; step 5.
- _the server message drifted from the element message_ → the thunk calls the element wrapper; `toEqual` tests in step 2.
- _messages show escaped quotes (`\'x\'`)_ → existing element behaviour copied by parity. **Possible follow-up:** unescape in both targets at once.
- _the hydrate target has the same bug, or breaks_ → its template bug is out of scope: it does not call `parseServerTemplateExpression` (✅ only the server file imports that). It **does** call `parseServerCondition` (✅ hydrate `:29`, `:289`), which is why that function stays non-throwing and the server uses the new `parseServerTargetCondition`; the hydrate regression test in step 2 guards it.
- _`parseTemplateParts` has the same tuple/fallback shape issue_ → ✅ its only internal caller is `jay-html-parser.ts:1060`, not a server render path. Noted as a follow-up.

## Verification Criteria

- The committed red test goes green.
- For each fixture `basics/invalid-{attribute,text,style,class,property,boolean-attribute,boolean-property}-binding`, `basics/invalid-text-binding-with-entity` and `basics/invalid-if-condition`: server `validations` `toEqual` element `validations` (length 1); server `val` is `''`; no throw. The boolean-attribute, boolean-property and if-condition fixtures use `title ==` (fails `condition`); the others use `title ^= 'x'` (fails template/`class`/style).
- Hydrate `basics/hydrate-invalid-non-interactive-condition`: no throw, one `Failed to parse expression [slowFlag ==]` validation.
- `basics/server-unknown-field-binding`: server output equals its expected fixture; it is not `''`.
- All existing server fixture tests pass unchanged (`validations: []`), and so do all `$parent` server tests.
- `yarn confirm` passes.

## Agent Feedback Loop (jay-feedback)

**Neither.** The mistake, an invalid expression, is already caught deterministically by the grammar, with a message that points to the guide. This change only stops the server target from turning it into a TypeError or a silent `if (false)`, and makes the server text identical to the element's. Agents have no new pattern to learn. The unknown-field drop is a separate follow-up and may need its own answer.

## Implementation Results

Implemented per the plan in `expression-compiler.ts` and `jay-html-compiler-server.ts`. All 19 server sites go through `doServerParse`; hydrate keeps `parseServerCondition`. The class `$parent` grep (step 4) returned no matches.

### Deviations

1. **PEG error detection.** `doServerParse` checks `e instanceof GrammarSyntaxError`, the `SyntaxError` class that the generated `expression-parser.cjs` exports (imported as `SyntaxError as GrammarSyntaxError`). This is stricter than `e.name === 'SyntaxError'`: a native JS `SyntaxError` thrown from a grammar action is rethrown unchanged.
2. **Text thunk helper.** The four text-node sites share a small `elementParseForText(text, variables)` helper (`parseTextExpression(textEscape(decodeHtmlEntities(text)))`; see "Merge with main" below), next to `elementParseForAttribute`. `:801` (`data-jay-dynamic`) passes its own inline thunk, as in the site table.
3. **`invalid-style-binding`: the element target reports nothing (pre-existing element bug).** On a grammar failure, `parseStyleDeclarations` returns the `styleDeclarations` fallback `RenderFragment('[]', …, [message])`. The element's `renderStyleAttribute` destructures `{ declarations, hasDynamic }` from it, gets `undefined`, takes the static `cssText` branch and drops the message. So the element has 0 validations, and the planned `toEqual` parity cannot hold. Element fixes are out of scope (Decision 8), so the style fixture has two tests instead of the shared parity test:
   - `reports an invalid style binding as a validation with no output` (green): the server returns `''` and one message, `Failed to parse expression [color: {title ^= 'x'}]…`. This is the message from the element's own `parseStyleDeclarations` wrapper, taken through `validationsOf`.
   - `reports the same invalid style binding validation in the element target` (`it.fails`, with a bug doc comment): it asserts the correct parity. It flips red when the element target is fixed, and then `.fails` must be removed. **Follow-up:** make `renderStyleAttribute` pass the fallback's validations through.
4. **Unknown-field fixture (step 3).** The expected `generated-server-element.ts` was hand-written before the first run. Reasoning: `Variables.resolveAccessor` returns `Accessor('vs', ['missing'], [message], JayUnknown)` for an unknown field, which renders `vs.missing`. `data-x` is neither a property, a boolean, `class` nor `style`, so it takes the generic attribute branch, `' data-x="' + escapeAttr(String(vs.missing)) + '"'`. The pre-scan finds a dynamic binding, so the root gets `jay-coordinate="S0/0"`. The only import is `escapeAttr`. The shape matches `basics/attributes` (`data-attribute="{text}"`). The first run matched. `build:check-types` type-checks fixtures, and `vs.missing` is not on the ViewState, so the line carries a `// @ts-expect-error` (precedent: `@ts-ignore` in other fixtures; `readFixtureFileRaw` strips comments before comparing).
5. **`:801` (`data-jay-dynamic`) has no fixture.** Its thunk mirrors the hydrate call, and it goes through the same `parseServerTemplateExpression` choke point as the tested text sites.
6. The `:546` and `:1165` comments were reworded as planned. `parseServerCondition`'s doc now says it is non-throwing and used by the hydrate target.

### Test results

- `compiler-jay-html`: the committed red test is green. 7 per-kind parity tests (text, text-with-entity, class, property, boolean attribute, boolean property, if) are green. The style server test is green, and the style element-parity test is an expected fail (`it.fails`). The unknown-field test is green. The hydrate regression test is green (`toHaveLength(1)`). Server test file: 37 passed, 1 expected fail (38).
- Existing server fixture tests and `$parent` server tests are unchanged and pass (steps 5–6).
- `yarn confirm` (jay root): passes, exit 0.

### Merge with main (string-literal escaping, Design Log #250)

This log was first numbered 250; main took #250 for compiler string-literal escaping, so it was renumbered to 252 while merging main into the branch. Conflicts were resolved as follows:

- `parseOptions()` now passes `escapeForGrammar` too, so `doParse` and `doServerParse` still parse with the same options as main's `doParse`.
- Every server parse site uses main's escaping (`escapeForGrammar`, which replaces `textEscape`; the `PROPERTY` sites now escape too, as on main).
- The element-parse thunks call exactly what main's element and hydrate targets call: text `parseTextExpression(escapeForGrammar(decodeHtmlEntities(text)))`; `data-jay-dynamic` `parseTextExpression(escapeForGrammar(value))` (hydrate, no entity decode); `PROPERTY` `parsePropertyExpression(escapeForGrammar(value))`; generic attribute `parseAttributeExpression(escapeForGrammar(value))`; `style`, `class` and boolean bindings unescaped, as before.
- The invalid-attribute test's expected message is unchanged: for `{title ^= 'x'}` (no `\` or backtick) `escapeForGrammar` gives the same `{title ^= \'x\'}` that `textEscape` did, which is what the element target reports.

### Known behaviours (follow-ups, not changed here)

- **A server parse error drops other server validations.** When a server parse throws `ServerTargetValidationError`, the server target returns only that error's validations; validations already collected elsewhere in the same file are dropped. The element target still reports them, so nothing is lost in a full build, but the server result alone is incomplete.
- **`jay-stack validate` reports each invalid binding twice.** It validates the element target and the server target and prefixes server messages with `[SSR]` (`packages/jay-stack/stack-cli/lib/validate.ts`, `packages/jay-stack/plugin-validator/lib/validate-route-jay-html.ts`), so one invalid binding shows as an element message and an `[SSR]` message. Follow-up: de-duplicate messages the targets share.

### Merge prep (renumber + one parse per binding kind)

- **Renumbered #252 → #253.** #252 went to reduced-motion validation (PR #227), merged first. File, index row, heading and every `DL#252` / `Design Log #252` reference in files this PR touches now say #253.
- **Deviation from decision 5 — the element parse is shared, not mirrored.** Decision 5 had the server file mirror the element `renderAttributes` branch order in `elementParseForAttribute`. That copy already drifted once (main added `escapeForGrammar` to the element `PROPERTY` branch; the copy had to be patched in the merge above). Now `jay-html-compiler-shared.ts` exports `parseTextBinding(text, variables)` and `parseAttributeBinding(attrCanonical, attrValue, variables)` — the one place that picks the parser per attribute kind and applies `escapeForGrammar` / entity decoding. The element target's `renderTextNode`, `renderAttributes` and its hydrate attribute renderer call them; the server's `elementParseForText` / `elementParseForAttribute` thunks call the same functions (style stays on the already-shared `parseStyleDeclarations`). `isBooleanMapping` moved to the shared module. Generated output is unchanged: every element, hydrate and server fixture test passes as before.
- **Not changed:** the `data-jay-dynamic` thunk still mirrors the hydrate text parse by hand (no entity decode, unlike text nodes) and has no fixture — follow-up, as listed above.
- **Verification:** `yarn build` ✓, `yarn build:check-types` ✓; `compiler-jay-html` 888 passed, 1 expected fail, 4 skipped.
