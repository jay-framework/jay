# Design Log #292 — The inspector reports what is bound on an element

**Status:** [Implemented] — approved by the owner, 2026-12-28. Extends DL#219 (inspector) and DL#285 (`node.policy`).

## Decisions for the Implementer (TL;DR)

1. **`node.bound: { text: boolean; attributes: string[] }`** in `jay:inspectResult`, always present, for `jay:inspectPoint` and `jay:inspectRect`. It says what comes from a binding on the clicked element: its own text, and which of its attributes.
2. **All attributes count,** also `class`, `style` and `disabled` (owner). Directives such as `if`, `forEach` and `ref` don't: they aren't attributes of the rendered element.
3. **Only direct text counts.** Text in a child element belongs to that child.
4. **Stamp:** `injectDevMarkers` writes `jay-dev-bound="#text src class"` when something is bound, never on a `<jay:…>` tag. `#text` can't be an attribute name.
5. **A binding is what the compiler treats as one:** `parseTemplateParts` returns `kind: 'binding'`, or the attribute is boolean and has a value (`disabled="isOff"`). Not a search for `{`, and not `parseTextBindingPaths`, which misses `{..name}`.
6. **`contentFromBinding` doesn't change.**

## Background

Two readers need this:

- **The editor** shows on hover what a user can do (DL#291, last slides of the presentation). `permissionsAt` says whether the policy lets them change the text. It can't say that there is no text to change, as in `<p>{description}</p>`. The editor shows the text icon by `text`, and the picture icon by `src` and `alt`.
- **The agent** that edits the element. It learns at once which parts are data, so it doesn't replace `{url}` with the address that it sees on screen.

## Problem

The inspector doesn't tell. `contentFromBinding` is set only when the clicked element, or all its child elements, have no `jay-dev-src` (✅ `generate-client-script.ts:391-396`), so for generated markup. `<p>{description}</p>` has its own `jay-dev-src`, so it looks like literal text. The browser can't find out either: a slow binding is plain text by then.

## Prior Art / Adjacent Mechanisms

| Mechanism                                    | Solves or constrains                                                                                                                                                                                                                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `injectDevMarkers` (DL#219)                  | Runs on the author's source before slow render, and again for SSR (✅ `dev-server.ts:1466`, `:1658`). The place to look at bindings.                                                                                                                                                 |
| `jay-dev-policy` / `node.policy` (DL#285)    | The model to copy: a static, space-separated attribute behind an always-present field. Not on `<jay:…>`, where it would become a prop.                                                                                                                                               |
| `contentFromBinding`                         | Answers another question: where to edit, since its `lines` point to the enclosing element. The AIditor agent relies on that.                                                                                                                                                         |
| `parseTemplateParts`                         | ✅ run: finds `{a}`, `{a.b}`, `{.}`, `{$index}`, `{!a}`, `{..name}` and bindings inside a URL; `&#123;b&#125;` in raw text is no binding, as in DL#262.                                                                                                                              |
| `parseTextBindingPaths` (DL#244)             | ✅ run: returns `[]` for `{..name}`. Not usable here.                                                                                                                                                                                                                                |
| `hasDynamicAttributeBindings`                | The compiler's own test (✅ `jay-html-compiler-server.ts:1173-1202`): skips directives, and a boolean attribute with a value is always dynamic. It needs the page's variables, which don't exist here, so only its two lists are reused: `isDirectiveAttribute`, `isBooleanMapping`. |
| DL#219 decision "inspect stays locator-only" | Kept: the field says that a value is bound, not to what. The agent still reads the binding at `node.lines`.                                                                                                                                                                          |

**Null hypothesis:** could the editor read the source at `node.lines` itself? It would need the grammar and the entity rules in the editor, and a file read per hovered element.

## Questions and Answers

**Q1. Which bindings count: every attribute, or only content?**
**A. (owner)** All attributes, and the direct text. It also helps the agent that edits the element. The editor picks what it needs: the text icon by `text`, the picture icon by `src` or `alt`.

**Q2. Why an object and not one list, `['text', 'src']`?**
With every attribute allowed, a name in the list could be mistaken for the text. `<body text>` and custom elements can have an attribute called `text`.

**Q3. `Price: {price}`: bound or not?**
Bound. The element's text can't be edited as a whole.

**Q4. A binding in a child: `<p>Hi <b>{name}</b></p>`?**
`text` is true for `<b>` and false for `<p>`.

**Q5. `<picture>` and `<video>`?**
The pointer hits the `<img>`, not its `<source>`. So an `<img>` in a `<picture>`, and a `<video>` or `<audio>`, also reports a bound `src` or `srcset` of the `<source>` elements that feed it.

**Q6. Generated markup (html-content)?**
An element without `jay-dev-src` comes from a binding as a whole: `text` is true, and `attributes` has all the attributes it has. The element that holds the binding, `<div>{post.body}</div>`, has its own stamp: `text` is true.

**Q7. How does the editor tell "not bound" from an older jay?**
`node.bound` is missing in an older jay.

**Q8. The attribute `alt="&#123;x&#125;"`?**
Bound, because the compiler reads it so: the parser decodes attribute values first (✅ run; open in DL#262 Q4). The field follows the compiler.

## Design

| Source                                                   | `text` | `attributes`        |
| -------------------------------------------------------- | ------ | ------------------- |
| `<p>{description}</p>`, `<li>{name}</li>` in a `forEach` | true   | `[]`                |
| `<p>Hello</p>`, also in a `forEach` or a region          | false  | `[]`                |
| `<img src="{url}" alt="A chair">`                        | false  | `['src']`           |
| `<a href="{url}" class="{cls}" if="on">More</a>`         | false  | `['href', 'class']` |
| `<button disabled="isOff">{label}</button>`              | true   | `['disabled']`      |

**Stamp** (`compiler-jay-html/lib/jay-target/inject-dev-markers.ts`, `markElement`): own text nodes are read raw, attributes decoded, as the compiler reads them. Comments don't count. A value that doesn't parse gives no stamp; the compiler reports it anyway. Names are in lower case, in source order. The stamp is static, so slow render, SSR and hydration copy it as they do `jay-dev-policy`.

**Inspector** (`stack-server-build/lib/generate-client-script.ts`, `__jayResolveElement`): reads the stamp of the clicked element `el`, not of `sourceEl` as `policy` does, because it describes that element.

```mermaid
flowchart LR
  A[jay-html source] -->|injectDevMarkers| B["jay-dev-bound='#text src'"]
  B --> C[slow render, SSR, hydration]
  C -->|jay:inspectPoint| D["node.bound"]
```

## Verification Criteria

1. Each row of the table above, `<b>` in `<p>`, `{..name}`, `&#123;`, a comment with braces and a `<jay:…>` tag, as a fixture of `inject-dev-markers`.
2. In a browser: a slow, a fast and an interactive binding all report `text`; literal text doesn't; an element inside html-content reports everything; an `<img>` in a `<picture>` with a bound `<source>` reports `srcset`.
3. The same answers for `inspectPoint` and `inspectRect`. No hydration warning. No `jay-dev-bound` without `sourceEditing`.
4. The tests of `contentFromBinding` and `node.policy` pass unchanged.

## Scope Pre-mortem

- **Which binding, and its source:** not reported (DL#219). The agent reads it.
- **Bound props of a region:** not reported, as today (`jay-dev-region-props` has only static ones).
- **Text directly in a region, `<jay:x ref="a">Hello</jay:x>`:** its wrapper has no `jay-dev-src` (✅ `assign-coordinates.ts:258-267`), so it counts as generated and reports its text as bound, also when it is literal. The editor then offers too little, not too much. Defer.
- **Components with their own jay-html:** unmarked, since only page files get markers (✅ the two calls above), so everything in them reports as bound. That suits the editor: the text isn't in the page's file.

## Implementation Plan

1. Stamp, with a fixture.
2. Inspector field, with a browser test next to the one of DL#285.
3. `devops/source-editing.md`, the changelog, and the "bound content" row in the smoke test's `what-is-this.html`.

## Trade-offs

- One more attribute on bound elements, only with `sourceEditing`.
- The editor maps names to icons itself, in return for one field that serves the agent too.

## Implementation Results

All three steps are done.

- **Stamp:** `boundParts` in `inject-dev-markers.ts`; fixture `test/fixtures/dev-markers/bound` with 19 elements. `compiler-jay-html` 960 passed.
- **Inspector:** `__jayBound` in `generate-client-script.ts`; page `dev-server/test/15b-source-editing-bound` with slow, fast and interactive bindings, a `<picture>` and html-content, by point and by rect, without console messages. `source-editing.test.ts` 9/9.
- **Deviations:** none.
- **Claims falsified:** none.

### Owner's answers (2026-12-28)

- Q3, Q4 and Q8: agreed.
- Q6: such an element should say that it comes from a binding, with the mark that exists. It does: it has `contentFromBinding: true`, now also checked in the browser test. `node.bound` says the same in its own terms, so an editor that reads only `bound` doesn't offer to edit it.

### Fixed in review (PR #287)

- A comment inside a binding, `{<!-- note -->name}`, hid it: the compiler merges the text on both sides of a comment first (`mergeAdjacentTextNodes`, DL#243). The stamp now does too.
- The guide's decision rule still called everything in a `forEach` or region bound. It now decides per text or attribute, by `bound` and `contentFromBinding`; the `stack` only helps to find the source.
- **Bound or static is now the compiler's own answer.** `parseTemplateParts` was wrong for `class` and `style`, which have their own grammars: `class="{value == '{' ? active}"` and `style="content: '{'; width: {width}px"` came out static, and `style="content: '{literal}'"` bound. The stamp now asks `parseTextBinding`, `parseAttributeBinding` and `parseStyleDeclarations`, with variables of an unknown type. This replaces decision 5 and the "Stamp" paragraph of the design where they name `parseTemplateParts`.

**Claims falsified** (this replaces "none" above):

- Prior Art, `hasDynamicAttributeBindings`: "needs the page's variables, which don't exist here". The parsers tell bound from static with an unknown type too; only their validations need the real one.
- Decision 5, `parseTemplateParts` returns what the compiler treats as a binding: not for `class` and `style`.
- Decision 5 and Prior Art, `{..name}` is a binding: `parseTemplateParts` accepts it, but the compiler rejects it in text. The form is `{$parent.name}` (DL#193). The fixture uses that now.
