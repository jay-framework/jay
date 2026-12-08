# Design Log #262 — Preformatted text and literal braces

**Status:** [Implemented]

## Decisions for the Implementer (TL;DR)

1. **`&#123;` / `&#125;` are literal braces in text, on every target.** Only a literal `{` / `}` character starts or ends a binding. Named forms count too (`&lbrace;` `&rbrace;` `&lcub;` `&rcub;`). Today the element target decodes entities _before_ it parses bindings (`parseTextBinding`, `jay-html-compiler-shared.ts:127-128`), so `&#123;` becomes a binding. The server and markdown targets already treat it as literal. The element target is changed to match them.
2. **Mechanism: sentinel, not grammar change.** Inside `parseTextBinding`, decode the brace entities to two private-use sentinels (U+E000 / U+E001), decode the other entities as today, run the grammar, then replace the sentinels in the rendered code with `{` / `}`. A JS escape, not a raw `{`, so a `$` before it cannot form `${` in a template literal.
3. **`<pre>` is parsed as HTML, not as raw text.** node-html-parser treats `pre` as a raw-text element by default (`html.js:1019-1024`), so `<pre><code>` reaches no target as elements. Parse with `blockTextElements: { script, noscript, style }`. The markdown target's re-parse workaround (`markdownChildNodes`, `jay-html-compiler-markdown.ts:327-339`) is deleted.
4. **Inside `<pre>`, whitespace is content.** A `preformatted` flag on each target's context is set on entering `<pre>`. Under it:
   - whitespace-only text nodes are kept (not filtered), on every target and in coordinate assignment;
   - text is pre-escaped with `escapeForGrammar(text, { preserveWhitespace: true })`: `\n` `\r` `\t` become JS escapes and every space after the first in a run becomes `\x20`, so the grammar's whitespace collapse never sees them. Same single parse path as DL#253; no grammar change.
5. **The leading newline after `<pre>` is dropped at compile time**, as the HTML parser does, so the element target's DOM matches the SSR DOM.
6. **No runtime change.** `createTextNode` / `textContent` already keep whitespace and braces.
7. **Validation: hint only.** The `dynamicText` parse-failure help (`expression-compiler.ts:356-362`) adds: "for a literal brace write `&#123;` / `&#125;`". No new rule.
8. **Slow render escapes braces.** `escapeTextValue` (`slow-render-transform.ts:234`) also encodes `{` → `&#123;`, `}` → `&#125;`, so a slow value containing braces is not re-parsed as a binding.

## Background

The jay-framework.dev home page shows code samples (a contract, jay-html, types, a component). Its markdown twin (DL#257) lost the indentation and every brace. The page does not use `<pre>`. Each line is a `<div class="code-line">` with `white-space: pre`, indentation is `&nbsp;` runs, and each brace is a CSS pseudo-element (`.cb::before { content: '{' }`). The author worked around jay-html, because a real code block cannot be written in it today.

## Problem

A probe compiled one page through each target (✅ executed, `readFileAndGenerate*File` on a scratch fixture):

| Source                                      | element                                                                                          | server                                  | markdown |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------- | -------- |
| `<pre><code class="language-ts">` + 2 lines | `'<code class="language-ts">const x = 1; y(x);</code>'` as **text** — tags visible, lines joined | `<code…>` written as HTML, lines joined | ✓        |
| `<pre>line1⏎    line2</pre>`                | `'line1 line2'`                                                                                  | `'line1 line2'`                         | ✓        |
| `<pre>{name}</pre>`                         | ✓                                                                                                | ✓                                       | ✓        |
| `<p>a &#123; b &#125; c</p>`                | ✗ parsed as binding `{ b }` → "data field [b] not found"                                         | ✓ (`&#123;` written, browser decodes)   | ✓        |
| `<p>use <code>&#123;title&#125;</code></p>` | ✗ binding `{title}`                                                                              | ✓                                       | ✓        |

Three causes:

- **C1 — raw-text `pre`.** node-html-parser's default `blockTextElements` includes `pre` (✅ `node_modules/node-html-parser/dist/nodes/html.js:1019-1024`). Its content becomes one text node.
- **C2 — whitespace collapse.** The `template` / `dynamicText` rules join words with one space (✅ `expression-parser.pegjs:436-441`, `string` rule `:756-757`). DL#250 keeps this on purpose for normal text; nothing switches it off for `<pre>`. Whitespace-only text nodes are also dropped (✅ `filterContentNodes`, `jay-html-compiler-shared.ts:56-60`; server `jay-html-compiler-server.ts:114`; coordinates `assign-coordinates.ts:239`).
- **C3 — decode before parse.** `parseTextBinding` = `parseTextExpression(escapeForGrammar(decodeHtmlEntities(text)))` (✅ `jay-html-compiler-shared.ts:127-128`). `node.innerText` is the _raw_ text in node-html-parser (✅ `nodes/node.js:33-37`), so the decode here is what turns `&#123;` into a binding brace. The server renders from the raw text (entities intact) and the markdown target decodes only static text after parsing (✅ `jay-html-compiler-markdown.ts:210-218`), which is why both are already right.

No jay-html file in this repo or in jay-website uses `<pre>` today (✅ grep: only the markdown-target fixture), so the change breaks nobody.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                                    | Solves / constrains                                                                                                                                           |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **DL#133** — templates are HTML; static text is decoded at compile time for `createTextNode` | Constrains: decoding stays; only the _order_ relative to parsing changes for braces.                                                                          |
| **DL#250** — `escapeForGrammar`, whitespace must stay raw so the grammar collapses it        | Constrains: the collapse stays for normal text. The `preserveWhitespace` option is the opposite rule, scoped to `<pre>`.                                      |
| **DL#253** — one shared `parseTextBinding` for element target and server validation thunk    | Constrains: the fix lives inside `parseTextBinding`, so the server's validation parity follows automatically.                                                 |
| **DL#242** — every text child takes a hydrate position                                       | Constrains: whitespace-only text kept inside `<pre>` must take positions in `assign-coordinates.ts` _and_ in each target, or hydration adopts the wrong node. |
| **DL#257** — markdown twin; `markdownChildNodes` re-parses `pre`                             | Subtracted: C1's fix makes the re-parse unnecessary.                                                                                                          |
| **`templateParts` rule** (`pegjs:458-472`) — whitespace-preserving static/binding split      | Considered for C2 and rejected: a second text-compile path beside `parseTextBinding` is the drift DL#253 removed.                                             |
| **`html-content`** (DL#261)                                                                  | Not a fit: code samples in a template are static source, not data.                                                                                            |
| **CSS `white-space: pre` on divs** (the site's workaround)                                   | The thing this replaces; invisible to the markdown target.                                                                                                    |

**Shared cause (rule 5).** The home page's CSS braces and the slow-render brace bug (decision 8) are two workarounds/gaps with one obstacle: jay-html has no literal-brace escape. Decision 1 removes the obstacle rather than adding a third workaround.

## Questions and Answers

**Q1. Why an entity, not a new escape syntax (`\{`, `{{`)?**
Null hypothesis: HTML already has one. `&#123;` is what any HTML-aware tool emits, it already works on server and markdown, and it needs no new syntax for designers or design tools to learn.

**Q2. Why the sentinel instead of changing the grammar?**
The grammar has no notion of entities; adding one to `string` changes every rule that uses it. The sentinel is local to `parseTextBinding` (one function, both directions), and keeps `escapeForGrammar` + grammar untouched.

**Q3. Why `preserveWhitespace` pre-escape instead of a `preformattedText` grammar rule?**
Same reasoning: no grammar change, one parse path (DL#253). Cost: generated code in `<pre>` reads `'const x = 1;\n \x20\x20\x20y(x);'`. Acceptable — it is generated.

**Q4. Attribute values (`title="&#123;x&#125;"`)?**
Open. node-html-parser decodes attribute values before the compiler sees them (DL#250 Background), so attributes need the raw attribute string. Proposed: defer to its own DL (pre-mortem).

**Q5. `textarea` and `white-space: pre` via CSS?**
`textarea` is not a raw-text element in node-html-parser and holds form state, not content. CSS-driven preformatting is invisible to the compiler by design (DL#257 field finding). Neither is handled.

## Design

```mermaid
flowchart LR
  src["jay-html text"] --> p{"inside &lt;pre&gt;?"}
  p -- no --> e1["escapeForGrammar"]
  p -- yes --> e2["escapeForGrammar<br/>preserveWhitespace"]
  e1 & e2 --> s["braces entities → sentinels<br/>decode other entities"]
  s --> g["grammar (dynamicText)"]
  g --> r["sentinels → { / }"]
```

### Text compile (`jay-html-compiler-shared.ts`)

```ts
export function parseTextBinding(
  text: string,
  variables: Variables,
  options?: { preformatted?: boolean },
): RenderFragment;
```

1. If `preformatted` and this is the first text child of `<pre>`: drop one leading `\n` / `\r\n` (decision 5; the caller passes the flag).
2. `protectBraceEntities(text)` → `&#123;` `&#x7b;` `&lbrace;` `&lcub;` → U+E000, closing forms → U+E001.
3. `decodeHtmlEntities` (as today).
4. `escapeForGrammar(text, { preserveWhitespace: preformatted })`.
5. `parseTextExpression(...)`, then `fragment.map(restoreBraces)` → U+E000 → `{`, U+E001 → `}`.

### Server and markdown

- **Server** writes static text raw (entities intact), so braces are already right. It gains the `preformatted` pre-escape for whitespace (✅ server static text already uses `escapeForGrammar` at `jay-html-compiler-server.ts:117`) and keeps whitespace-only text inside `<pre>` (`:114`).
- **Markdown** loses `markdownChildNodes`; whitespace-only text inside `<pre>` is kept (`:200`, `:373`). Its builder already keeps `pre` text verbatim (`markdown.ts:358-368`).

### Parser (`jay-html-parser.ts:1348`)

```ts
const root = parse(html, { blockTextElements: { script: true, noscript: true, style: true } });
```

⚠️ assumed: no other code relies on `pre` being a single text node (to verify with a repo grep for `'pre'` / `PRE` during implementation).

### Hydrate

Whitespace-only text inside `<pre>` takes a coordinate position (`assign-coordinates.ts:239` gains the `preformatted` exception) and the hydrate target emits a static position for it. ⚠️ assumed: the hydrate target's position counting (`jay-html-compiler-hydrate.ts:1113`, `:1212`) uses the same filter — verified only by the fixtures below.

## Scope pre-mortem

| Not handled                                                          | Decision                                                                                                                          |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Literal braces in **attribute values**                               | Defer — own DL (Q4). Slow-render `escapeAttributeValue` stays as is until then.                                                   |
| **React target** (JSX collapses whitespace in text; JSX text braces) | Defer — React target is out of scope, as in DL#250. Note the gap in the React fixture list.                                       |
| `textarea`, CSS `white-space`                                        | Not handled (Q5).                                                                                                                 |
| Syntax highlighting                                                  | Not in scope: a `<pre><code class="language-x">` is plain text; highlighting is the page's own CSS/JS or a plugin.                |
| The jay-framework.dev home page                                      | Follow-up in jay-website once released: rewrite the four panels as `<pre><code class="language-…">`, braces as `&#123;`/`&#125;`. |

## Implementation Plan

1. **Red fixtures first** — `test/fixtures/basics/preformatted/` (`<pre><code>` with indentation and blank lines, `<pre>` with `{binding}` mixed with indented static text, whitespace-only text between two `<span>`s inside `<pre>`, leading newline) and `basics/literal-braces/` (`&#123;…&#125;` in `<p>`, inline `<code>`, inside a dynamic template `a &#123; {name}`, `$&#123;x&#125;`). Expected outputs for **element, hydrate, server** and **markdown** targets.
2. Parser option (decision 3); delete `markdownChildNodes`.
3. `parseTextBinding` brace sentinel + `escapeForGrammar` `preserveWhitespace` (decisions 1, 2, 4).
4. `preformatted` context flag in element, hydrate, server, markdown targets and `assign-coordinates.ts`; leading-newline drop.
5. Parse-failure hint (decision 7); slow-render brace escape (decision 8) with a slow-render test.
6. Runtime test: render the element target into jsdom and `toEqual` the `<pre>`'s `textContent` against the source text.
7. Live example: a code-sample page in `examples/jay-stack/smoke-test`, with smoke tests on the SSR HTML, the `.md` twin, and the hydrated page after an interaction.
8. Agent-kit: `designer/jay-html-template-syntax.md` — "Literal braces" and "Code blocks" sections.

## Verification

- The probe table's ✗ cells become ✓ on every target, checked by fixtures (full `toEqual`, no `toContain`).
- Hydrating SSR output of `basics/preformatted` adopts every node (no position mismatch) — runtime hydrate test.
- jay-framework.dev home page, rebuilt with `<pre><code>`: identical look, and its `.md` twin shows fenced code blocks with indentation and braces.

## Trade-offs

- **Generated code in `<pre>` is less readable** (`\x20` runs). Chosen over a second parse path.
- **Two private-use code points become reserved** in jay-html text. A template containing U+E000/U+E001 literally would turn them into braces. Acceptable: private-use characters do not appear in authored text.

## Implementation Results

### What changed

| File (`compiler-jay-html/lib/…` unless noted)                       | Change                                                                                                                                                                        |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `jay-target/jay-html-parser.ts`                                     | `blockTextElements: { script, noscript, style }`; new `dropPreLeadingNewline` after `mergeAdjacentTextNodes`                                                                  |
| `jay-target/string-literal-escaping.ts`                             | `escapeForGrammar(text, { preserveWhitespace })`; `protectBraceEntities`, `restoreBraceSentinelsInCode` / `InText`                                                            |
| `jay-target/jay-html-compiler-shared.ts`                            | `isPreformatted(node)`, `isIgnorableWhitespace(node)` (used by `filterContentNodes`); `parseTextBinding(text, vars, options)`; `decodedGrammarInput`; `restoreBraceSentinels` |
| `jay-target/jay-html-compiler.ts`                                   | `renderTextNode` takes the node, passes `preserveWhitespace`                                                                                                                  |
| `jay-target/jay-html-compiler-server.ts`                            | five text sites → one `parseServerText(node, vars)`; `openTagEnd` writes `>\n` after `<pre>`                                                                                  |
| `jay-target/jay-html-compiler-hydrate.ts`                           | both text-node sites use `parseTextBinding` (decoded, braces protected, whitespace kept)                                                                                      |
| `jay-target/jay-html-compiler-markdown.ts`                          | `markdownChildNodes` deleted; dynamic text decoded via `decodedGrammarInput`; `<pre>` whitespace kept                                                                         |
| `expressions/expression-compiler.ts`                                | `dynamicText` help: "For a literal brace (code samples), write &#123; and &#125;."                                                                                            |
| `slow-render/slow-render-transform.ts`                              | `escapeTextValue` also encodes `{` / `}`                                                                                                                                      |
| `stack-cli/agent-kit-template/designer/jay-html-template-syntax.md` | "Literal braces" and "Code blocks (`<pre>`)" sections; a Common Errors row                                                                                                    |

### Deviations from the design

1. **The `preformatted` flag is derived from the node, not threaded through each target's context** (decision 4, plan step 4). `isPreformatted(node)` walks `parentNode` to a `<pre>`. One shared `isIgnorableWhitespace` replaces the per-site whitespace checks, and `filterContentNodes` and `textCoordinate` use it, so server and hydrate count `<pre>` whitespace text the same way without any context change.
2. **`assign-coordinates.ts` needed no change.** Element coordinates count only elements (`walkChildren` skips text nodes); the `:239` filter decides only whether a region body is wrapped. The ⚠️ in the Hydrate section is resolved: text positions come from `textCoordinate` (shared filter), and STATIC entries from `filterContentNodes` (shared filter).
3. **C1 was an inconsistency inside the pipeline, not only a parser default.** `assignCoordinatesToJayHtml`, `injectDevMarkers`, the three slow-render parses and `production-build`'s `resolveJayHtmlPaths` already parsed with `blockTextElements: { script, style }`. Only `parseJayFile` used node-html-parser's default. Aligned it.
4. **The server always writes a newline after `<pre>`** (new; `openTagEnd`). Decision 5 drops the source's leading newline at compile time, but bound content can start with a newline too (`<pre>{code}</pre>`), and the browser would drop it. The extra `\n` is the one the browser drops.
5. **Three more decode-vs-parse bugs, same root cause as C3, fixed** (no existing fixture covered them):
   - **Server dynamic text was double-encoded.** The `template` rule wraps the whole text, static part included, in `escapeHtml(…)`, so `a &amp; {x}` rendered `a &amp;amp; X` (shows `a &amp; X`). Dynamic text now parses the decoded input (`decodedGrammarInput`); static text still writes the raw HTML.
   - **Hydrate dynamic text was not decoded.** The `adoptText` accessor came from the raw text, so the first client update wrote `&amp;` / `&#123;` literally. It now uses `parseTextBinding`, the element target's parse.
   - **Markdown dynamic text was not decoded** (`&amp;` in the markdown). Same fix.
6. **Plan step 6 (jsdom element render) is covered by the smoke test instead.** The `/preformatted/` page has a conditional `<pre>` (false at SSR) and forEach `<pre>` items that the client creates with element code; the smoke test checks their exact `textContent` in Chromium, in dev and production.
7. **Not changed:** the markdown builder's `^\n` strip in `fencedCode` (`ssr-runtime/lib/markdown.ts`). The compiler now drops the HTML leading newline itself, so the strip only matters for a `<pre>` whose content starts with two newlines (it loses one blank line in the markdown). Left as is.

### Tests

- `compiler-jay-html`: 938 passed, 1 expected fail, 4 skipped (was 920 before: +6 element/hydrate/server fixture tests, +2 coordinate-comment parity entries in the existing loop, +2 markdown-target tests, +3 slow-render tests, +5 escape unit tests). Fixtures: `basics/preformatted`, `basics/literal-braces`, `markdown-target/preformatted`. No existing fixture output changed.
- Smoke test (`examples/jay-stack/smoke-test`, new page `/preformatted/`): 154/154, 16 new (8 dev + 8 production) — the SSR DOM with JavaScript off, as hydrated, three Steps (client-written text, a conditional `<pre>` created and removed, forEach items created), no `[jay hydration]` warnings, no console errors, and the exact `.md` twin.
- `yarn test` (whole monorepo): 73/73 packages pass.
- The first smoke run caught a page bug through validation: `{label}` inside the forEach `<pre>` needed `{$parent.label}`.

### Found, not fixed

- **`jay-cli definitions` is flaky** (`examples/jay/scrum-board`: "failed to find exported member TaskViewState type in module ./task.jay-html.d"). A transform reads a `.d.ts` while the same run is still writing it. It fails in about 1 run in 6, with main's compiler too (2/12), so it is not caused by this change.
