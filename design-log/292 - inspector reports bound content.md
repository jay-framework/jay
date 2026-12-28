# Design Log #292 — The inspector reports which content is bound

**Status:** [Design] — waiting for the owner's review. Extends DL#219 (inspector) and DL#285 (`node.policy`).

## Decisions for the Implementer (TL;DR)

1. **`node.bound: string[]`** in `jay:inspectResult`, always present, for `jay:inspectPoint` and `jay:inspectRect`. It lists the content of the clicked element that comes from a binding: `'text'` for its own text, and the names of its bound content attributes. `[]` means that nothing in it is bound.
2. **Only content counts,** by the editing policy's definition (DL#291 Q14, Q18): own text; `src`, `srcset`, `alt` and `poster` on media; `href` on `<a>`. A bound `class`, `style`, `if` or `placeholder` isn't listed.
3. **One list of content attributes.** `isContentAttribute` moves from `editing-policy/lib/changes/attributes.ts` to `compiler-shared`, which both packages already depend on.
4. **Stamp:** `injectDevMarkers` writes `jay-dev-bound="text src"` when the list isn't empty, never on a `<jay:…>` tag.
5. **A binding is what `parseTemplateParts` returns as `kind: 'binding'`.** Not a search for `{`, and not `parseTextBindingPaths`, which misses `{..name}`.
6. **`contentFromBinding` doesn't change.**

## Background

The editor wants to show on hover what a user can do with an element (DL#291, last slides of the presentation). `permissionsAt` says whether the policy lets them change the text. It can't say whether there is a text to change: in `<p>{description}</p>` it comes from data, and editing it in the page is impossible. The editor shows no text icon there.

## Problem

The inspector doesn't tell. `contentFromBinding` is set only when the clicked element, or all its child elements, have no `jay-dev-src` (✅ `generate-client-script.ts:391-396`), so for generated markup. `<p>{description}</p>` has its own `jay-dev-src`, so it looks like literal text. The browser can't find out either: a slow binding is plain text by then.

## Prior Art / Adjacent Mechanisms

| Mechanism                                    | Solves or constrains                                                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `injectDevMarkers` (DL#219)                  | Runs on the author's source before slow render, and again for SSR (✅ `dev-server.ts:1466`, `:1658`). The place to look at bindings.                    |
| `jay-dev-policy` / `node.policy` (DL#285)    | The model to copy: a static, space-separated attribute that becomes an always-present array. Not on `<jay:…>`, where it would become a prop.            |
| `contentFromBinding`                         | Answers another question: where to edit, since its `lines` point to the enclosing element. The AIditor agent relies on that.                            |
| `parseTemplateParts`                         | ✅ run: finds `{a}`, `{a.b}`, `{.}`, `{$index}`, `{!a}`, `{..name}` and bindings inside a URL; `&#123;b&#125;` in raw text is no binding, as in DL#262. |
| `parseTextBindingPaths` (DL#244)             | ✅ run: returns `[]` for `{..name}`. Not usable here.                                                                                                   |
| `isContentAttribute` (DL#291)                | The list of content attributes. ✅ Imported only by the comparison code of `editing-policy`, not by its browser build.                                  |
| DL#219 decision "inspect stays locator-only" | Kept: the field says that a value is bound, not to what. The agent still reads the binding at `node.lines`.                                             |

**Null hypothesis:** could the editor read the source at `node.lines` itself? It would need the grammar and the entity rules in the editor, and a file read per hovered element.

## Questions and Answers

**Q1. Which bindings count: every attribute, or only content?**
Only content (owner to confirm). The field tells the editor what a user can't edit by typing. For classes and styles that isn't the question, and with every attribute most elements of a real page would be "bound".

**Q2. Why a list and not `{ text, src }`, as AIditor asked for?**
`content` covers `alt` and `href` too. With two booleans, a user with `content: yes` who opens the link or alt-text field of a bound one is told it can be edited. A list has the same shape as `node.policy`. The editor maps it: text icon off with `'text'`, picture icon off with `'src'` or `'srcset'`.

**Q3. `Price: {price}`: bound or not?**
Bound. The element's text can't be edited as a whole. Telling the literal part apart isn't needed for an icon.

**Q4. A binding in a child: `<p>Hi <b>{name}</b></p>`?**
`<b>` gets `['text']`, `<p>` gets `[]`. Each element reports its own text.

**Q5. `<picture>` and `<video>`?**
The pointer hits the `<img>`, not its `<source>`. So an `<img>` in a `<picture>`, and a `<video>` or `<audio>`, also reports the bound attributes of the `<source>` elements that feed it.

**Q6. Generated markup (html-content)?**
An element without `jay-dev-src` comes from a binding as a whole, so it reports every name: `['text', 'src', 'srcset', 'alt', 'poster', 'href']`. The element that holds the binding, `<div>{post.body}</div>`, has its own stamp: `['text']`.

**Q7. How does the editor tell "not bound" from an older jay?**
`node.bound` is `[]` in the first case and missing in the second.

**Q8. The attribute `alt="&#123;x&#125;"`?**
Bound, because the compiler reads it so: the parser decodes attribute values first (✅ run; open in DL#262 Q4). The field follows the compiler.

## Design

```ts
// jay:inspectResult
node: {
  lines, policy: string[], bound: string[], tag, html, rect, contentFromBinding?
}
```

| Source                                                   | `node.bound` |
| -------------------------------------------------------- | ------------ |
| `<p>{description}</p>`, `<li>{name}</li>` in a `forEach` | `['text']`   |
| `<p>Hello</p>`, also in a `forEach` or a region          | `[]`         |
| `<img src="{url}" alt="A chair">`                        | `['src']`    |
| `<img src="/a.png" alt="{name}">`                        | `['alt']`    |
| `<a href="{url}">More</a>`                               | `['href']`   |
| `<a class="{cls}" if="on">More</a>`                      | `[]`         |

**Stamp** (`compiler-jay-html/lib/jay-target/inject-dev-markers.ts`, `markElement`): own text nodes are read raw, attributes decoded, as the compiler reads them. Comments don't count. A text that doesn't parse gives no stamp; the compiler reports it anyway. The value is static, so slow render, SSR and hydration copy it as they do `jay-dev-policy`.

**Inspector** (`stack-server-build/lib/generate-client-script.ts`, `__jayResolveElement`): reads the stamp of the clicked element `el`, not of `sourceEl` as `policy` does, because it describes that element.

```mermaid
flowchart LR
  A[jay-html source] -->|injectDevMarkers| B["jay-dev-bound='text src'"]
  B --> C[slow render, SSR, hydration]
  C -->|jay:inspectPoint| D["node.bound: ['text', 'src']"]
```

## Verification Criteria

1. Each row of the table above, `<b>` in `<p>`, `{..name}`, `&#123;`, a comment with braces and a `<jay:…>` tag, as fixtures of `inject-dev-markers`.
2. In a browser: a slow, a fast and an interactive binding all report `['text']`; literal text reports `[]`; an element inside html-content reports all names; an `<img>` in a `<picture>` with a bound `<source>` reports `srcset`.
3. The same answers for `inspectPoint` and `inspectRect`. No hydration warning. No `jay-dev-bound` without `sourceEditing`.
4. The tests of `contentFromBinding` and of `editing-policy` pass unchanged.

## Scope Pre-mortem

- **Which binding, and its source:** not reported (DL#219). The agent reads it.
- **Text directly in a region, `<jay:x ref="a">Hello</jay:x>`:** its wrapper has no `jay-dev-src` (✅ `assign-coordinates.ts:258-267`), so it counts as generated and reports everything as bound, also for literal text. The editor then offers too little, not too much. Defer.
- **Components with their own jay-html:** ⚠️ assumed unmarked, so everything in them reports as bound. That suits the editor: the text isn't in the page's file.
- **`title`, `placeholder`, `aria-label`:** `design` in the policy, so not listed. If the policy's list grows, this field follows.

## Implementation Plan

1. Move `isContentAttribute` to `compiler-shared`, without a change in behavior.
2. Stamp, with fixtures.
3. Inspector field, with the browser test next to the one of DL#285.
4. `devops/source-editing.md`, the changelog, and a "bound" row in the smoke test's `what-is-this.html`.

## Trade-offs

- One more attribute on bound elements, only with `sourceEditing`.
- The editor maps names to icons itself, in return for one field that also covers links and alt texts.
