# Design Log #284 — Shared TypeScript analysis for code validators

**Status:** [Implemented] — approved 2026-12-23 (Q1–Q12 answered)
**Owner packages:** new `packages/compiler/compiler-shared-typescript`; `compiler`, `compiler-shared`, `compiler-jay-stack`, `stack-cli`, `a11y-validator`

## Decisions for the Implementer (TL;DR)

1. **New package `@jay-framework/compiler-shared-typescript`** (Q1), between `compiler-shared` and `compiler`: `compiler` / `compiler-jay-stack` / `stack-cli` / validator plugins → `compiler-shared-typescript` → `compiler-shared` + `typescript-bridge`. It holds the TS parsing, the binding resolver and the code-scan helpers. Its name starts with `compiler-`, so the DL#179 leak scan already keeps it out of plugin serve entries (`validate-plugin.ts:802` ✅ verified).
2. **Move, don't copy** the binding resolver out of `compiler/lib/components-files/` (Q2): `name-binding-resolver.ts`, `source-file-binding-resolver.ts`, `flattened-access-chain-utils.ts`, `typescript-extras.ts`, `isFunctionLikeDeclarationBase` (from `ts-utils/ts-compiler-utils.ts`), `create-ts-source-file-from-source.ts`, `ts-utils/extract-imports.ts`. `compiler` imports them from the new package; its re-exports of moved files, `index.ts` lines 3, 6, 10, 12, 13 and 17, are removed (no shim, CLAUDE.md). Lines 14–16 (`SourceFileStatementDependencies`, `mkTransformer`) stay. The secure-split analyzers stay in `compiler`.
3. **`compiler-shared` stops depending on TypeScript.** It drops `export * from '@jay-framework/typescript-bridge'` (`compiler-shared/lib/index.ts:21` ✅ verified, its only TS use) and the `typescript` / `typescript-bridge` deps. No package imports `ts` from `compiler-shared` (✅ verified: multi-line import scan of `packages/` and `examples/`, 2026-12-23). `compiler`, `compiler-analyze-exported-types` and `rollup-plugin` import `typescript-bridge` without declaring it (✅ verified, scan of `package.json`): each must declare it in the same step, or clean build order and strict installs break.
4. **One parse per file per validate run.** A `SourceFileCache` owned by `stack-cli validate` creates each `ParsedSource` (text, `ts.SourceFile`, a lazily built `SourceFileBindingResolver`) once. Every built-in check and every plugin validator reads the same object.
5. **What is scanned: the component entry plus its relative imports, `.ts` or `.js`** (Q4). The entry is `page.ts` for pages (only `page.ts`, no `page.js`) and `<name>.ts` for headfull components, as `findComponentFile` does today. From the entry, relative imports are followed transitively into `.ts/.tsx/.js/.jsx/.mjs` files under the project root, excluding `node_modules`.
6. **Plugins get it through `ctx.code?: ComponentCode`** on `JayHtmlValidationContext`, declared with module augmentation from `compiler-shared-typescript` so that `compiler-shared` stays TS-free (Q5). Built outside the per-validator loop (`validate.ts:2101` builds `ctx` once per validator × file ✅ verified).
7. **The resolver does not track reassignment** (Q3, ✅ verified by probe below). Add a `reassigned` flag to `Variable`, set when an assignment targets it. The code-scan helpers (not `flattenVariable`) treat a reassigned binding as **unknown**, which gives no finding. This replaces today's _wrong_ answer (it resolves to the initializer).
8. **`SourceFileBindingResolver.explain` accepts `ts.Expression`** (widened from `Identifier | PropertyAccessExpression`, `source-file-binding-resolver.ts:186` ✅ verified). `resolvePropertyAccessChain` already handles `refs['h']` (`name-binding-resolver.ts:318-323`, ✅ verified by probe).
9. **Migrate five checks** to the AST: stack-cli direct-document-access + scroll lock, touch listeners (DL#248), INP (DL#249), `RAW-HTML-SINK` (DL#242, Q10), and a11y `focus-non-focusable-ref` (DL#279, PR #266, rebased). Reduced-motion JS (DL#252) is deferred (Q6).
10. **Plugin-developer docs:** new `agent-kit-template/plugin/code-validators.md`, linked from `plugin/INSTRUCTIONS.md` and the "Validator Utilities" section of `plugin/validation.md`.
11. **One code suppression, applied centrally** (Q9): `// jay-allow: <prefix>/<rule>[, …] [-- reason]`, on the line or the line above, read from comment trivia. Findings carry `rule` + `location` (new optional fields on `JayHtmlValidationFinding`); `stack-cli validate` drops suppressed ones for built-ins and plugins alike. Replaces `jay-dom: allow` / `jay-gesture: allow` / `jay-inp: allow` / `jay-validations: RAW-HTML-SINK`; a leftover old marker warns. **Warnings only:** an `error` finding is never suppressed (Q11).

## Background

Six checks read component JS/TS today, each with its own file lookup and its own regex dialect:

| Check                                       | Where                                                            | Input                                                  |
| ------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------ |
| Direct `document.*` access + scroll lock    | `stack-cli/lib/validate.ts:789-857` ✅                           | raw lines, **not masked**                              |
| Touch listeners (DL#248)                    | `validate.ts:874-903` ✅                                         | masked lines + read-back of original text              |
| INP (DL#249)                                | `stack-cli/lib/inp-responsiveness.ts` ✅                         | masked text + bracket matching for `.withInteractive(` |
| `RAW-HTML-SINK` (DL#242)                    | `stack-cli/lib/validate-html-safety.ts:125-153` ✅               | own `findComponentFile` copy; raw lines, not masked    |
| `focus-non-focusable-ref` (DL#279, PR #266) | `a11y-validator/lib/validators/focus-call-rules.ts`              | own file read; masked text, six regexes, paren matcher |
| Reduced-motion JS (DL#252)                  | `design-system-validator/lib/validators/reduced-motion-js.ts` ✅ | own `src/` walk; masked regex                          |

Meanwhile, `compiler` has had a scope-aware binding resolver for years (`basic-analyzers/`), used to find event handlers on refs (`find-event-handler-functions.ts:41-44`: `accessChain.root.param === ctor.parameters[1]` ✅ verified) and to recognize the `makeJayStackComponent` chain (`compiler-jay-stack/.../find-builder-methods-to-remove.ts:88` ✅ verified).

## Problem

1. **Regex gives wrong answers** on ordinary code. Probe of PR #266's scanner (copied verbatim, 22 snippets, 2026-12-23):
   - false positive: `refs.h.exec$(() => input.focus())`
   - false positive: shadowed `el` in a nested arrow
   - silent: `other.tabIndex = 0` or `other.setAttribute('tabindex', …)` exempt `el`
   - silent: `el.focus(); el.tabIndex = -1` (wrong order, still a bug)
   - silent: renamed / aliased / destructured `refs`, `refs['h']`

   stack-cli's document check also fires on comments/strings and on a local named `document`, and misses `const d = document`.

2. **Each check re-reads and re-scans the file.** No shared parse, no shared lookup (PR #266 copies `findComponentFile`, its Deviation 3).
3. **Only the entry file is scanned.** `document.getElementById` in `./dom-helpers.js` imported by `page.ts` is invisible.
4. **Shared cause (CLAUDE.md rule 4):** DL#242, #248, #249, #252 and #279 each worked around the same obstacle, which is that validators have no parsed source. This DL removes the obstacle.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                                                        | Where                                                                                      | Solves / constrains                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SourceFileBindingResolver` + `NameBindingResolver` + `flattenVariable`                                          | `compiler/lib/components-files/basic-analyzers/` ✅                                        | **Solves the core question**: what does this expression refer to (param #N of which function, global, import, literal), through aliases and destructuring. Depends only on `typescript-bridge` ✅. Gaps: reassignment, `explain` signature. |
| `findEventHandlersBlock`                                                                                         | `building-blocks/find-event-handler-functions.ts:41` ✅                                    | The "is this a ref access" pattern: root is `ctor.parameters[1]`. Reused as `refAccess`.                                                                                                                                                    |
| `findComponentConstructorCalls` / `findComponentConstructorsBlock`                                               | `building-blocks/find-component-constructor-calls.ts`, `find-component-constructors.ts` ✅ | Finds `makeJayComponent`'s constructor (named or inline). Misses `.withInteractive(fn)`. **Not moved**: pulls `JAY_COMPONENT` and building-block types; `interactiveConstructors` re-implements the 20-line lookup over the resolver.       |
| `isPartOfJayStackChain`                                                                                          | `compiler-jay-stack/.../find-builder-methods-to-remove.ts:88` ✅                           | Resolves the `makeJayStackComponent` chain via the resolver. Private; same logic used by `interactiveConstructors`.                                                                                                                         |
| `createTsSourceFileFromSource(path, code, scriptKind)`                                                           | `building-blocks/create-ts-source-file-from-source.ts` ✅                                  | Parse with a `ScriptKind`, which gives JS support. Moved.                                                                                                                                                                                   |
| `extractImportedModules`, `isRelativeImport`                                                                     | `ts-utils/extract-imports.ts` ✅                                                           | Import graph. Moved.                                                                                                                                                                                                                        |
| `scoped-source-file-statement-analyzer`, `compile-function-split-patterns`, `source-file-statement-dependencies` | `basic-analyzers/` ✅                                                                      | Secure-sandbox main/sandbox code split. **Not reused** (different question).                                                                                                                                                                |
| `maskSource`                                                                                                     | `compiler-shared/lib/source-masking.ts` ✅                                                 | Stays for reduced-motion (Q6) and until all users move.                                                                                                                                                                                     |
| `findComponentFile` / `readComponentSource`                                                                      | `stack-cli/lib/component-source.ts:14-29` ✅                                               | Entry lookup (`<name>.ts`, else `page.ts`). Moves into the new package as the cache's entry lookup.                                                                                                                                         |
| `scannedComponents`                                                                                              | `validate.ts:2352,2458` ✅                                                                 | Per-run dedupe of component files. Replaced by `SourceFileCache`.                                                                                                                                                                           |
| Plugin `JayHtmlValidationContext`                                                                                | `compiler-shared/lib/plugin-validators.ts:39-66` ✅                                        | Gains `code?` via augmentation (Q5).                                                                                                                                                                                                        |
| `plugin-validator` own `ts.createSourceFile`                                                                     | `plugin-validator/lib/validate-plugin.ts:1112` ✅                                          | Parses plugin `index.ts` for exports. Could use the package; not required. Out of scope.                                                                                                                                                    |

**Null hypothesis.** "Keep `maskSource` + regex, fix the probe cases one by one." Rejected: each fix is another regex. Shadowing, aliasing, ordering and receiver identity are scope questions, which is exactly what the existing resolver answers. No new analysis is invented; existing code moves to where validators can reach it.

## Questions and Answers

**Q1: Where does the shared TS code live?**
A (user): **New `compiler-shared-typescript`** between `compiler` and `compiler-shared`, so `compiler-shared` (imported by every plugin, even type-only) carries no TypeScript dependency.

**Q2: Move or copy the resolver?**
Proposal: move. Two copies of a 700-line resolver would drift. Only `compiler`, `compiler-jay-stack` and `rollup-plugin` import these symbols from `@jay-framework/compiler` (✅ verified: `transform-jay-stack-builder.ts`, `find-builder-methods-to-remove.ts`, `jay-plugin-context.ts` → `createTsSourceFileFromSource`).
A (user): **Move.**

**Q3: Does the binding resolver handle reassignment?**
A (verified, 2026-12-23): **No.** `NameBindingResolver` binds a name only at its declaration (`addVariableDeclarationList`, `name-binding-resolver.ts:286-304` ✅). No `BinaryExpression` handling exists in either resolver file (✅ grep). Probe:

| Code                                  | `r.h` / `h` resolves to      | Correct       |
| ------------------------------------- | ---------------------------- | ------------- |
| `let r; r = refs; r.h.exec$`          | `[h]` root **none**          | unknown       |
| `let r = props; r = refs; r.h.exec$`  | `[h]` on **param#0 `props`** | ✗ wrong       |
| `let h = refs.a; h = refs.b; h.exec$` | `[a]` on param#1             | ✗ wrong (`b`) |

The secure split does not need it because it treats every assignment statement as sandbox-only (`scoped-source-file-statement-analyzer.ts:277-280` ✅). Validators would act on a wrong root.
Proposal: in the `SourceFileBindingResolver` walk, on `=` / compound assignment whose left side is an identifier, look the variable up and set `variable.reassigned = true`. `flattenVariable` is **unchanged** (the compiler's results must not move); the code-scan helpers walk the `assignedFrom` / `accessedFrom` chain and return "unknown" if any variable on it is reassigned. Flow-sensitive tracking is rejected: a warning-only validator can afford "unknown".
A (user): **Approved.**

**Q4: Which files?**
A (user): **Pages are `page.ts` only. Follow its imports, `.ts` or `.js`.**
Resolution rules (proposal): only relative specifiers (`isRelativeImport`); try the specifier as written, then `.ts/.tsx/.js/.jsx/.mjs`, then the `.js`→`.ts` swap (ESM TS convention), then `/index.*`. Skip `.jay-html`, `.jay-contract`, `.css` and other non-code imports. Stay under `projectRoot`, never `node_modules`. Follow transitively with a visited set. The entry for a headfull component stays `<name>.ts` (same as `findComponentFile`).

**Q5: How does `ctx` carry a TS type if `compiler-shared` is TS-free?**
Options: (a) module augmentation: `compiler-shared-typescript` declares `declare module '@jay-framework/compiler-shared' { interface JayHtmlValidationContext { code?: ComponentCode } }`; (b) `code?: unknown` in `compiler-shared` plus `getComponentCode(ctx)` in the new package; (c) plugins call `componentCode(ctx)` which reads through a cache keyed by `ctx`.
Proposal: (a). It's typed (✅ verified: augmentation merges against tsup's bundled `export { type X }` output, also through `JayHtmlValidatorFn`), needs no runtime accessor, and is visible as soon as a validator imports anything from the new package.
A (user): **(a) module augmentation.**

**Q6: Reduced-motion JS (DL#252, project validator walking all of `src/`)?**
Proposal: defer. It is project-level, not tied to a component graph; moving it needs a `sources` handle on `ProjectValidationContext`. It already covers JS, and its file-level heuristic ("any `matchMedia(prefers-reduced-motion)` in the file") is not a scope question. Revisit if: a false positive or false negative report.
A (user): **Deferred.**

**Q7: Does the a11y focus rule follow refs into imported helpers (`focusIt(refs)`)?**
Proposal: no, not in this DL. The import graph serves file-local checks (document access, touch). Interprocedural ref flow needs call-site → parameter mapping. Known miss, as in DL#279's pre-mortem.
A (user): **Known miss.**

**Q8: INP over imported files?**
Proposal: no. DL#249 scans only the interactive constructor; imported helpers called from it are a known miss, as today.
A (user): **Known miss.**

**Q9: How are code findings suppressed?**
Today (✅ verified, `validate.ts`, `inp-responsiveness.ts`) there are three markers, one per check: `// jay-dom: allow`, `// jay-gesture: allow` (kept separate on purpose, DL#248), and `// jay-inp: allow`. Each is matched with `line.includes(marker)`, so the marker text inside a string also suppresses, and each message spells out its own hint. Plugin code findings have no code suppression at all: PR #266 offers only the page-level `a11y: { allow-focus-non-focusable-ref: true }`. That cannot cover a finding in a `.js` helper shared by several pages. DL#176 requires every warning to have a suppression.
Proposal: one directive, applied centrally (design § Suppression in code):

- `// jay-allow: <rule-id>[, <rule-id>…] [-- reason]` (also `/* … */`).
- On a line with code it covers that line; alone on its line it covers the next code line.
- Rule ID required (no blanket allow). IDs are `<prefix>/<rule>`. Built-ins: `dom/direct-access`, `dom/body-style-overflow`, `gesture/swipe-touch-listener`, `inp/blocking-dialog`, `inp/settimeout-zero-yield`. Plugins use their `validationOverrides` key as the prefix (`a11y/focus-non-focusable-ref`), so one rule has the same name in jay-html and in code.
- Read from real comment trivia only, never from string text.
- The old markers are removed (CLAUDE.md: no backward compatibility). `validate` warns on a leftover old marker and names the replacement. Otherwise a removed marker would silently stop suppressing.

A (user): **Approved as proposed**: `jay-allow: <prefix>/<rule>` and the leftover-marker warning.

**Q10: `RAW-HTML-SINK` (DL#242)?** Found in review: a sixth code reader, with its own `findComponentFile` copy and a fourth marker, `// jay-validations: RAW-HTML-SINK <reason>`.
A (user): **Migrate it**; it is another workaround for the same obstacle. Rule ID `html/raw-sink`. DL#242 requires a reason, so for this rule `jay-allow` works only with a `-- reason`; without one the finding stays and its hint asks for the reason.

**Q11: Does `jay-allow` suppress errors?**
A (user): **No, errors must be fixed.** The central filter drops only `severity: 'warning'` findings, and the hint is appended only to warnings.

**Q12: INP in `makeJayComponent` constructors?** Today only `.withInteractive(…)` is scanned; `interactiveConstructors` returns both.
A (user): **Yes, scan both.** Intended behaviour change: new INP warnings on client-only components.

## Design

```mermaid
flowchart LR
    V[stack-cli validate] --> C[SourceFileCache<br/>one per run]
    C -->|componentCode jay-html| G["ComponentCode<br/>entry + relative imports"]
    G --> P1[ParsedSource page.ts]
    G --> P2[ParsedSource ./dom-helpers.js]
    P1 --> R[resolver - lazy]
    V --> B[built-in .ts checks<br/>document, touch, INP]
    V --> PV[plugin validators<br/>ctx.code]
    B --> G
    PV --> G
```

### Package `@jay-framework/compiler-shared-typescript`

```
packages/compiler/compiler-shared-typescript/
  lib/
    binding/            # moved from compiler/basic-analyzers (+ reassigned flag, explain widened)
    parse/              # createTsSourceFileFromSource, extract-imports, isFunctionLikeDeclarationBase
    sources/            # SourceFileCache, ParsedSource, ComponentCode, findComponentFile, import resolution
    code-scan/          # helpers for validators
    validation-context.ts  # module augmentation (Q5)
    index.ts
```

Dependencies: `@jay-framework/compiler-shared` (`withOriginalTrace`, `JayHtmlValidationContext`), `@jay-framework/typescript-bridge`, `typescript`.

### Source model

```ts
export interface ParsedSource {
  /** Absolute path. */
  path: string;
  /** Path relative to the project root, for messages. */
  relativePath: string;
  text: string;
  sourceFile: ts.SourceFile; // ScriptKind from the extension
  /** Built on first access. */
  readonly resolver: SourceFileBindingResolver;
  lineOf(node: ts.Node): number; // 1-based
  /** `{ file: relativePath, line }` for a finding at `node` (Q9). */
  locate(node: ts.Node): CodeLocation;
  /** `jay-allow` directives by covered line, from comment trivia; built on first access (Q9). */
  readonly suppressions: ReadonlyMap<number, ReadonlySet<string>>;
}

export interface ComponentCode {
  entry: ParsedSource;
  /** entry first, then relative imports, transitively; each file once. */
  files: ParsedSource[];
}

export class SourceFileCache {
  constructor(projectRoot: string);
  get(absPath: string): ParsedSource | undefined; // undefined if unreadable
  componentCode(jayHtmlAbsPath: string): ComponentCode | undefined;
}
```

### Code-scan helpers (only what the migrated checks need)

```ts
/** `makeJayComponent(render, ctor)` constructors and `makeJayStackComponent()…withInteractive(ctor)` arguments. */
export function interactiveConstructors(source: ParsedSource): ts.FunctionLikeDeclarationBase[];

/** `['lineItems','heading']` when `expr` is a ref access rooted at `ctor.parameters[1]`; unwraps `.find(…)`. */
export function refAccess(
  source: ParsedSource,
  expr: ts.Expression,
  ctor: ts.FunctionLikeDeclarationBase,
): string[] | undefined;

/**
 * `expr` resolves to the global `name` (not shadowed, aliases followed), e.g. `document`.
 * A leading `window.` / `globalThis.` is the global object itself: `window.document` is `document`.
 */
export function isGlobalAccess(
  source: ParsedSource,
  expr: ts.Expression,
  name: string,
  path?: string[],
): boolean;

/** `node` resolves to `param` of `fn` (by node identity, so shadowing is respected). */
export function isParam(
  source: ParsedSource,
  node: ts.Expression,
  param: ts.ParameterDeclaration,
): boolean;
```

**Resolver rules the helpers depend on** (review probe, 2026-12-23, ✅ each result observed):

- `reassigned` is set in a **second pass**, after all declarations are bound: a function can assign a `let` declared further down.
- A root may be `undefined` (`let d; d.x()`): treat as unknown, never dereference.
- `refs.h!.exec$` and `refs satisfies T` resolve to root `Other` today: unwrap non-null and `satisfies` like `as`.
- `catch (document)` and `for (const { document } of xs)` resolve to the **global** today: bind catch variables and destructured loop variables.
- The import walk must also follow `export … from './x'`; `extractImportedModules` returns only `import` declarations, so barrel files would be missed.

### Built-in check migration (stack-cli)

- `checkDirectDocumentAccess(code: ComponentCode)`: visit `CallExpression` / `PropertyAccessExpression` in every file of `code.files`; fire when `isGlobalAccess(…, 'document', [method])`. Emits `rule: 'dom/direct-access'` + `location`; suppression is central (§ Suppression in code).
- `checkTouchListeners`: `addEventListener` whose first argument is a `touch*` string literal, or `ontouch*` property call/assignment. All files.
- `findInpWarnings`: inside `interactiveConstructors(entry)` only (Q8).
- `checkRawHtmlSinks` (Q10): assignment to `.innerHTML` / `.outerHTML`, `.insertAdjacentHTML(…)` calls, and global `document.write` / `writeln`. All files. `rule: 'html/raw-sink'`.
- The per-run cache replaces `scannedComponents`. A helper file imported by several pages is reported once, under its own `relativePath`.

### a11y `focus-non-focusable-ref` (PR #266)

For each ctor in `interactiveConstructors(ctx.code.entry)`, find `exec$` calls with `refAccess` on the receiver. Take the callback's first param `p`. Report when the callback contains `p.focus()` (`isParam`), and no `p.tabIndex = …` / `p.setAttribute('tabindex', …)` (string literal arg) comes **before** it by node position. The ref path is then matched to the jay-html as PR #266 does. The finding carries `rule: 'a11y/focus-non-focusable-ref'` and `location: source.locate(focusCall)`. The page-level `allow-focus-non-focusable-ref` key stays.

### Suppression in code (Q9)

```ts
// compiler-shared (TS-free; plain fields)
export interface CodeLocation {
  /** Project-relative path of the .ts/.js file. */
  file: string;
  line: number;
}
export interface JayHtmlValidationFinding {
  // …existing fields
  /** `<prefix>/<rule>`, e.g. `a11y/focus-non-focusable-ref`. Required for code suppression. */
  rule?: string;
  /** Set when the finding is in component code rather than the jay-html. */
  location?: CodeLocation;
}
```

```mermaid
flowchart LR
    F[finding: rule + location] --> S{"SourceFileCache.get(location.file)<br/>.suppressions(line) has rule?"}
    S -->|yes| X[dropped]
    S -->|no| R["reported as file:line, plus hint<br/>Suppress with // jay-allow: rule"]
```

- **Central, not per check.** `stack-cli validate` filters built-in and plugin findings in one place, so validators never parse comments. The `Suppress with …` hint is appended by `validate` for every finding with `rule` + `location`, replacing the per-message hints.
- **Directive grammar:** `/^\s*jay-allow:\s*([\w-]+\/[\w-]+(?:\s*,\s*[\w-]+\/[\w-]+)*)\s*(?:--.*)?$/` over the text of each comment found by `ts.forEachLeadingCommentRange` / `forEachTrailingCommentRange` (scanned once per file). "Next code line" is the line of the first token after the comment.
- **Warnings only** (Q11). An `error` finding passes the filter untouched.
- **Reported:** a malformed `jay-allow` (no rule ID); a leftover `jay-dom: allow` / `jay-gesture: allow` / `jay-inp: allow` or `jay-validations: RAW-HTML-SINK` (with its replacement). Both are warnings, located like any code finding.
- **jay-html findings** (no `location`) keep the page-level `<script type="application/jay-validations">` mechanism (DL#174) unchanged.

### Agent-kit docs

- **New `plugin/code-validators.md`:** when to read code (`ctx.code` is `undefined` when the jay-html has no component file), the source model, the four helpers, and one full example (a "no `alert()` in the interactive constructor" validator). It also covers the "unknown means silent" rule, emitting `rule` + `location` (which gives `jay-allow` support for free), and importing from `lib/tools.ts` only (leak scan). Linked from the `plugin/INSTRUCTIONS.md` table and `validation.md` → Validator Utilities.
- **Developer / designer guides:** replace the old markers with `jay-allow` in `developer/component-refs.md:286-292`, `developer/responsiveness-guide.md`, `designer/validation-guide.md` (✅ grep, 2026-12-23), with one short "Suppressing code warnings" section in `developer/component-refs.md` that the others link to.

## Verification Criteria

1. Every probe case in Problem §1 and Q3 is a fixture with the correct result (finding or none).
2. `document.getElementById` in a `.js` file imported by `page.ts` is reported with that file's path and line; the same helper imported by two pages is reported once.
3. A string `"document.getElementById"` and a comment do not fire; `const document = …` does not fire; `const d = document; d.querySelector(…)` fires.
4. Each `.ts` file is parsed once per run (counter in a test around `SourceFileCache`).
5. Existing DL#248 / #249 / #279 fixtures pass unchanged, or each difference is listed in Implementation Results with why.
6. `compiler-shared` builds with no `typescript` dependency; `compiler`, `compiler-jay-stack`, `rollup-plugin` tests pass after the move.
7. `jay-stack validate` on `examples/jay-stack/fake-shop`: same warnings as before, minus documented false positives. The examples contain no direct `document` access (✅ grep), so also plant one violation per migrated rule, in `page.ts` and in an imported helper.
8. Suppression fixtures (Q9): a trailing `// jay-allow: dom/direct-access` drops the finding; one on the line above drops it; a wrong rule ID does not; `"jay-allow: dom/direct-access"` inside a string does not; a plugin finding with `rule` + `location` in an imported `.js` file is dropped by a directive there; `// jay-dom: allow` yields the leftover-marker warning; an `error` finding is not dropped (Q11); `html/raw-sink` without a reason is not dropped (Q10).
9. `window.document.querySelector(…)` and `window.alert(…)` fire; a helper reached through `export * from` is scanned.

## Scope Pre-mortem

| Gap                                                 | Decision                                                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Reduced-motion JS on the shared cache               | Deferred (Q6)                                                                                                |
| Refs passed to helpers in other files / functions   | Known miss (Q7)                                                                                              |
| INP in imported helpers                             | Known miss (Q8)                                                                                              |
| Flow-sensitive reassignment                         | Rejected: reassigned ⇒ unknown (Q3)                                                                          |
| Non-relative imports (`@/x` path aliases, packages) | Known miss; path aliases need tsconfig resolution, own DL if needed                                          |
| Dynamic `import()`                                  | Not followed                                                                                                 |
| `plugin-validator` export scan on the new package   | Out of scope                                                                                                 |
| Headless plugin code (component in `node_modules`)  | Out of scope (as DL#279 Q6)                                                                                  |
| Type-aware checks (`HTMLElement` vs component ref)  | Out of scope: no `Program` / type checker, parse only                                                        |
| Plugin finding in a helper shared by several pages  | Accepted: reported once per page (small risk, user)                                                          |
| Unused / unknown-rule `jay-allow` directives        | Deferred: plugin rule IDs are not declared anywhere, so "unknown" cannot be told from "plugin not installed" |
| File-level or block-level `jay-allow`               | Not added: line scope only, so every suppression sits next to the code it excuses                            |
| `jay-allow` for project-validator findings (DL#232) | Deferred with Q6                                                                                             |

## Implementation Plan

1. **Package + move.** Create `compiler-shared-typescript` (copy `typescript-bridge`'s `package.json` / `vite.config.ts` / `tsconfig.json` shape). `git mv` the files in TL;DR 2 with their tests. Declare `typescript-bridge` where it is used undeclared (TL;DR 3) and add the new package to the Vite `external` lists. Update imports in `compiler`, `compiler-jay-stack`, `rollup-plugin`. Remove `compiler`'s re-exports. Drop TS from `compiler-shared`. `yarn build && yarn test` for the compiler group.
2. **Resolver fixes.** Tests first: reassignment fixtures (Q3 table), `explain(ElementAccessExpression)`. Then `reassigned` (second pass) + widened `explain`, non-null / `satisfies` unwrapping, catch and destructured loop bindings.
3. **Sources.** `SourceFileCache`, `ParsedSource`, import resolution (Q4), `ComponentCode`. Fixtures: `.ts → .js → .ts` chains, `.js`→`.ts` swap, `index` resolution, cycle, `node_modules` skip.
4. **Code-scan helpers.** Fixtures for `interactiveConstructors` (both component styles), `refAccess`, `isGlobalAccess`, `isParam`.
5. **Suppression.** `rule` / `location` on `JayHtmlValidationFinding`; `ParsedSource.suppressions`; central filter + hint in `validate`; malformed and leftover-marker warnings. Fixtures per Verification 8.
6. **stack-cli migration.** Wire the cache into `validate`; port document access / scroll lock, touch, INP, raw HTML sinks (emitting `rule` + `location`); delete `component-source.ts`, the masked-line code and the four old markers. Old markers → `jay-allow` in every guide, in the same PR: the developer / designer guides, `developer/html-safety.md`, and a11y-validator's `focus-and-dialogs.md` / `swipe-gestures.md`. Fill `ctx.code` for plugins.
7. **a11y.** Rebase PR #266 onto `ctx.code`; append `↩️ Reversed by DL#284` to DL#279 TL;DR 4 and its index line.
8. **Docs.** `plugin/code-validators.md`, links in `INSTRUCTIONS.md` and `validation.md`; DL#147 note that code checks now use the AST; DL#176 note on the `jay-allow` mechanism.
9. `yarn confirm`; live run on `fake-shop` (Verification 7).

**PR split:** steps 1–2 (no validator change); 3–6; 7–8. `yarn confirm` on each.

## Examples

✅ Silent: tabindex made focusable first, on the same element

```ts
refs.listHeading.exec$((el) => {
  el.tabIndex = -1;
  el.focus();
});
```

❌ Warns (regex did not): `tabIndex` set on another element

```ts
refs.listHeading.exec$((el) => {
  other.tabIndex = 0;
  el.focus();
});
```

✅ Silent (regex warned): the callback focuses some other element

```ts
refs.dialog.exec$(() => firstInput.focus());
```

❌ Warns (regex did not): `document` access in an imported `.js` helper

```js
// src/pages/cart/dom-helpers.js, imported by page.ts
export const scrollTop = () => document.querySelector('main').scrollTo(0, 0);
```

✅ Suppressed, trailing or on the line above, with a reason

```ts
const canvas = document.createElement('canvas'); // jay-allow: dom/direct-access -- offscreen export
// jay-allow: dom/direct-access -- coordinate hit-test, no ref can exist
const hit = document.elementFromPoint(x, y);
```

❌ Not suppressed: blanket allow, a marker in a string, or the old marker (the old marker also warns)

```ts
document.querySelector('main'); // jay-allow:
log('jay-allow: dom/direct-access');
document.querySelector('main');
document.querySelector('main'); // jay-dom: allow
```

## Trade-offs

- **One more package** in exchange for a TS-free `compiler-shared` and one home for code analysis.
- **Parse cost:** `createSourceFile` per component file and import, once per run. No `Program`, no type checking.
- **Warnings stay heuristic** where the resolver says "unknown", but the misses are explicit (unknown root) rather than accidental (regex shape).
- **The move touches the compiler** (`compiler`, `compiler-jay-stack`, `rollup-plugin`) for a validator feature. `flattenVariable` is untouched, and the `reassigned` flag and the widened `explain` signature are additive. Two resolver fixes do reach the compiler: `x!` / `satisfies` now resolve through, and catch / destructured loop variables no longer resolve to an outer or global binding. Both replace a wrong or missing answer; the compiler and `compiler-jay-stack` suites guard them.

## Implementation Results

### PR 1: steps 1–2 (2026-12-23)

- **Package + move:** `compiler-shared-typescript` holds `binding/` and `parse/`. `sources/`, `code-scan/` and the module augmentation come with steps 3–4. The moved tests moved with their files; `isFunctionLikeDeclarationBase` is in `parse/function-like.ts`.
- **Dependencies:** `compiler-shared` has no TypeScript dependency. `compiler`, `compiler-analyze-exported-types` and `rollup-plugin` now declare `typescript-bridge`.
- **Resolver:** `reassigned` (second pass, `binding/find-assigned-identifiers.ts`), `explain(ts.Expression)`, `x!` / `satisfies` unwrapping, catch and destructured loop bindings. 37 new tests in `binding-gaps.test.ts`; 23 failed before the fix.
- **`reassigned` also covers** `++` / `--`, destructuring targets (with defaults and rest) and `for (x of …)` without a declaration, not only `=` / compound assignment with an identifier (Q3).
- **Existing expectations changed:** two loop tests in `source-file-binding-resolver.test.ts` gain `reassigned: true` (`i++`, `z = z + 1`). Compiler tests are unchanged.
- **Tests:** compiler-shared-typescript 132/132, compiler 157/157, rollup-plugin 47/47, compiler-jay-stack 73/73, compiler-shared 137/137, cli 7/7, compiler-analyze-exported-types 8 passed (4 skipped).
- **Downstream:** all runtime, jay-stack and plugin suites pass (dev-server 965/965, stack-cli 341/341, a11y-validator 447/447); all 46 packages build and type-check; the examples build and pass.
- **Known limit (kept):** an alias inside a function declared above its source (`function f() { const q = d; … } const d = document;`) resolves to a global named `d`, because initializers are resolved in file order. For validators this is a miss, not a false finding.
- **Compiler tests added in review:** 10 cases for the effect on the main/sandbox split: `!` / `satisfies` in handler reads, calls and ref registrations, and catch / loop variables that shadow a global pattern. All 10 fail on the old resolver. compiler is now 167/167, and `yarn confirm` passed (run by the reviewer, before these tests).
- **Claims falsified:** "Five checks read component JS/TS" (six, Q10); "the compiler's results do not change" (corrected in Trade-offs before implementation).

### PR 2: steps 3–6 (2026-12-23)

- **Sources:** `sources/` (`SourceFileCache`, `parseSource` → `ParsedSource`, import walk, comments, suppressions) and `code-scan/` (the four helpers over one `resolveKnown`, which answers "unknown" for a reassigned variable or a missing root).
- **stack-cli:** `component-code-checks.ts` (document access, scroll lock, touch, raw sinks), `inp-responsiveness.ts` (about 330 → 66 lines), `code-findings.ts` (central filter, hint, leftover and malformed markers). `component-source.ts` and all masked-line code are deleted.
- **Tests:** compiler-shared-typescript 229/229, stack-cli 365/365, compiler-shared 140/140 (the `maskSource` tests moved there). The full build, the workspace type check and all 74 packages with tests pass.
- **Live run (Verification 7):** `fake-shop`, `smoke-test` and `design-system-demo` give the same findings as before (compared as sorted JSON). In `fake-shop`, one violation per rule planted in `page.ts` and in an imported `planted.js` were all reported at the right file and line, except INP in the helper (Q8).

**Deviations and decisions**

- **Report shape:** a code finding is reported with `file` = the code file plus new `line` and `rule` fields, printed as `file:line`. Before, `file` was the jay-html and the message began with `page.ts:12 —`. The jay-html path would be wrong for a helper shared by pages.
- **`suppressions` is `Map<line, Suppression[]>`** (`rule`, `reason?`), not `Map<line, Set<rule>>`: `html/raw-sink` needs the reason (Q10). `ParsedSource` also exposes `comments`, which the marker warnings read.
- **`.withInteractive(…)` is traced to the `makeJayStackComponent` import** (PR 2 review; first matched by method name). The resolver follows a builder held in variables. A builder imported from another file, or returned by a local function, is unknown, so it is skipped. Compared with matching by name over the repo's 290 files that use either API, only two of `full-stack-component`'s own test files differ (they import from `../../lib`). Fixtures that declared the builder locally now import it.
- **Type-only imports are not followed;** they bring in no code.
- **One finding per rule and line** for the per-file checks, as before. INP still reports each call.
- **A finding is located at the accessed name,** so in a chain over several lines the comment goes next to `.ontouchend(…)`, not at the start of the chain.
- **Added:** `innerHTML +=` and `document.writeln(` are raw sinks. ``style[`overflow`]`` still counts, so the resolver now reads template-literal keys without substitutions.

**Fixture differences (Verification 5)**

- DL#242: a sink in a comment or string no longer fires.
- DL#248: messages name `addEventListener('touchmove')` in one form, whatever the quotes; the `[swipe-touch-listener]` prefix is the `rule` field.
- DL#249: `window.confirm(` is reported as `confirm(`; generic arrow constructors are now scanned; `x.setTimeout(…, 0)` on another object is not.

**Bug from PR 1, fixed here:** `compiler-shared` lost `typescript` entirely, but its `build:check-types` script runs `tsc`, so the workspace type check failed with "command not found". It is now a dev dependency; the published package still has none.

**Known limits:** a constructor imported from another file is not scanned for INP (as before). A `jay-allow` in a `{/* … */}` JSX comment covers only its own line.

**Claims falsified:** PR 1's "all 46 packages type-check" did not hold for the workspace command (above). "Six checks read component JS/TS": there is a seventh code marker, `// jay-action: allow-get-request` (DL#234), in `plugin-validator`'s action scan. It reads action files, not component code, so it is left alone; the leftover-marker warning does not mention it.

### PR 3: steps 7–8 (2026-12-24)

Built on PR #266's branch.

- **a11y:** `focus-call-rules.ts` reads `ctx.code.entry` with `interactiveConstructors`, `refAccess` and `isParam`. The file lookup, six regexes and paren matcher are gone. Findings carry `rule` and `location`.
- **Docs:** new `plugin/code-validators.md`, linked from `INSTRUCTIONS.md` and `validation.md`; addenda in DL#147, DL#176 and DL#279.
- **Tests:** a11y-validator 457/457, compiler-shared-typescript 229/229, stack-cli 365/365. All steps of `yarn confirm` pass (74 packages with tests). The example in `code-validators.md` was type-checked and run.
- **Live run:** in `fake-shop`, a `.focus()` planted on a disabled button, through an alias, was reported at its line in `page.ts`; the same call under `jay-allow` and one on an enabled button were not.

**Deviations and decisions**

- **`resolveKnown` is now exported.** The rule needs it to accept a callback passed by name (`exec$(focusHeading)`), and other validators will need the same.
- **The message names the jay-html, not the code line.** The finding is located in the code, but the fix goes in the jay-html, and one `page.ts` can serve several.
- **Peer dependencies:** a11y-validator declares `compiler-shared-typescript` and `typescript-bridge` as peers, like `compiler-shared`, so that it uses the same TypeScript instance that parsed the code.
- **Hint for a disabled control:** the rule suggested `tabindex="-1"`, which does not help a `disabled` control. It now says to enable it or focus another element.
- **Merged, not rebased:** `main` was merged into PR #266's branch, to keep its author's commits.

**Fixture differences (Verification 5, DL#279)**

- The fixtures now give their function to a real builder. A function that is not an interactive constructor is not scanned.
- A finding is at the `.focus()` call; before, at the start of the `refs…` expression. In `basic`, `functionForm` moves from line 28 to 29.
- New in `code-forms`: refs under another name, `refs['x']`, destructured refs, an item held in a variable, a named callback and an element alias all fire. `tabIndex` set after `focus()` now fires. A shadowed element name, a reassigned ref and a `refs` outside a constructor do not.

**Claims falsified:** DL#279 Q3 ("other names, destructuring and `refs[name]` are a documented miss") and its pre-mortem row "Element passed out of the callback (`exec$(focusFirst)`)" no longer hold for a literal key and for a function in the same file.

### Follow-up: object literals (2026-12-24)

- **Bug:** `flattenVariable` threw "Cannot read properties of undefined (reading 'name')" for `const api = { load() {} }; api.load();`, and for a spread, accessor, computed or numeric key. `resolvePropertyAccessChain` put `undefined` in `properties` for each of them. The bug is older than this DL, but `interactiveConstructors` resolves every call in the file, so one such call made `jay-stack validate` fail for the page.
- **Fix:** these members get no entry in `properties`, so their value is unknown and gives no finding.
- **Known limit:** a property before a spread (`{ d: document, ...rest }`) still resolves to its own value, although the spread can replace it.
- **Known limit fixed (review):** members are now read in order, so a later member replaces an earlier one of the same name. A spread or computed key drops the members before it, and a method or accessor removes its name. `{ d: document, ...rest }`, `{ r: refs, r() {} }` and `{ r: props, r: refs }` no longer resolve to the replaced value.
