# Design Log #243 — Coordinates for absent children and dynamic text

Status: **IMPLEMENTED (2026-12-06, uncommitted for review).** Bug fix plus simplification. Follow-up of DL#242 (`adoptDynamicElement`
positional walk). Found by the smoke `/text-adoption/` page.

Revisions before implementation (review, yoav):

1. Hydration locates nodes by **coordinate**, not by position, so an absent child gets a coordinate
   comment rather than an anonymous `<!---->`.
2. Dynamic text gets a coordinate comment too. Only static text is matched by order.

## Decisions for the Implementer (TL;DR)

1. **Everything hydration touches is found by coordinate.**
   - Elements: the `jay-coordinate` attribute, unchanged.
   - An `if` / `forEach` that rendered **nothing** at SSR: a comment `<!--jc:COORD-->` in its place.
   - Dynamic text among element siblings: a comment `<!--jc:COORD/tN-->` **before** the text node.
2. **The absent-child comment fixes the bug.** It sits between the texts on either side, so the parser
   cannot merge them, and it is an owned node that Kindergarten can insert before. The text comment
   gives text an identity; it fixes nothing by itself (Q6).
3. **Text coordinate = `<base>/t<n>`.** `<base>` is the prefix the parent's element children use;
   `n` counts the parent's significant text children. A shared compiler helper computes it, so the
   server and hydrate targets agree (the DL#183 alignment test extends to it).
4. **Comments are found once per parent.** `adoptDynamicElement` scans its direct children once, builds
   a `jc:` coordinate → comment map, and passes it to each child's `_setGroup`. This avoids a scan per
   child (quadratic). `buildCoordinateMap` is unchanged: it runs per forEach item scope
   (`context.ts:292`), so a comment walk there would cost per item.
5. **`adoptDynamicElement`, simplified:**
   - Pass 1: each child claims its nodes by coordinate. `_setGroup` children (`if`, `forEach`, text)
     look up their comment; adopted elements own the direct child that contains their `dom`.
   - Pass 2: `STATIC` entries take the leftover unowned nodes, in order.
6. **One `adoptText(accessor, coordinate)`.** The coordinate is either an element's (that element holds
   only this text) or a `…/tN` text coordinate (a comment in the parent, resolved in `_setGroup`).
   The DL#242 `_claim` protocol, `passedLaterGroup`, and text whitespace handling are removed.
7. **`hydrateConditional` gains a `coordinate` parameter.** `hydrateForEach` already has `itemCoordinate`.
8. **Placeholders stay as anchors.** An `if` inserts before its comment. A `forEach` keeps its comment
   **last** in the group (Q1).
9. **One hydrate entry per position.** A non-interactive guarded conditional becomes
   `...(c ? [adoption] : [STATIC])`; the `STATIC` takes the comment as a leftover.
10. **Server only.** Client rendering emits no comments (Q3).
11. **Merge adjacent template text nodes after parsing** (Q11). The parser drops template comments, but
    leaves the text on either side as separate nodes, unlike the browser. Merging them in one place,
    right after `parse(html)`, gives every target the same text nodes the browser will build.

## Problem

The HTML parser merges adjacent text. When a child renders nothing at SSR, the text on both sides of it
becomes **one** node, while the hydrate code has **two** entries. Kindergarten also has no node for
the empty child to position against.

| Template                                        | SSR DOM (✅ curl, smoke `/text-adoption/`) | Hydrated result (✅ Playwright)                          |
| ----------------------------------------------- | ------------------------------------------ | -------------------------------------------------------- |
| `<p>{label} <em if="flagB">B</em> tail</p>`     | `<p>L0  tail</p>`                          | the first update overwrites the merged node: `tail` lost |
| `<p>head <em if="flagB">B</em> tail</p>`        | `<p>head  tail</p>`                        | `<em>` re-inserted after the merged node: `head tailB`   |
| `<p>{label}: <span forEach="noItems"/> end</p>` | `<p>L0:  end</p>`                          | `end` lost                                               |

No warning fires.

**More cases (smoke page extended, ✅ Playwright, 4 Step states incl. emptied lists).** All are the same
merge, reached through other kinds of child:

| Template                                                     | Hydrate entries (✅ built hydrate module)                 | Hydrated result                        |
| ------------------------------------------------------------ | --------------------------------------------------------- | -------------------------------------- |
| `a <i if=B>1</i><b if=B>2</b> z` (two absent in a row)       | `STATIC, if, if, STATIC`                                  | `a z12`                                |
| `head <em if=fastHidden>F</em> {label} <b if=B>B</b>`        | `STATIC, ...(fastHidden ? [...] : []), adoptText, if`     | `head L0 L0` (text duplicated + warns) |
| `{label} <jay:button if=B>…</jay:button> tail`               | `adoptText, hydrateConditional(childCompHydrate), STATIC` | `tail` lost                            |
| multi-line `{label}` / `<em if=B>` / `tail`                  | `adoptText, if, STATIC`                                   | `tail` lost                            |
| `head <em if=slowHidden>S</em> {label} <b if=B>B</b>` (slow) | `STATIC, ...(viewState.slowHidden ? …), adoptText, if`    | `head L0 L0` (Q9)                      |

Passing (no change needed): absent child first or last (`<em if=B/> tail`, `head <em if=B/>`), a
fast-only guarded conditional with an adoption inside, and the plain-`STATIC` fast conditional before
an element. **The latent plain-`STATIC` bug suspected earlier does not reproduce** (`c-fast-if-shift`).

**A template comment between texts** (same merge, from the parser side). `parse(html)`
(`jay-html-parser.ts:1301`) drops comments (node-html-parser's default), but leaves **two** text nodes
(✅ scratch run: `head <!-- note --> {label} <em>` → `["head ", " {label} ", <em>, …]`). The server
writes them back to back, and the browser makes one node.

| Template                                   | SSR DOM (✅)      | Hydrated result (✅ Playwright)               |
| ------------------------------------------ | ----------------- | --------------------------------------------- |
| `head <!-- note --> {label} <b if=B>B</b>` | `head  L0 `       | `head L0 L1 B`: text duplicated               |
| `a <!-- note --> b <em if=B>B</em> z`      | `a  b  z`         | `a b zB`: `<em>` out of order                 |
| `<span>{label}<!-- note -->{empty}</span>` | `<span>L0</span>` | never updates: two text children, not adopted |

## Prior Art / Adjacent Mechanisms

| Mechanism                                      | Solves / constrains                                                                                                                                                                                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Shared cause (DL#195 rule)**                 | DL#102 (`childIndex`), DL#242 (`ownerIndex`, `passedLaterGroup`, empty-text `ensureNode`) and this bug all work around one obstacle: **nodes with no coordinate (absent children, text) are matched by position.** This is the second workaround, so this DL removes the obstacle instead. |
| Coordinates (DL#103, DL#126)                   | Elements are found by `jay-coordinate` (✅ `context.ts:347-365`, `buildCoordinateMap` `:468-489`). Assignment counts **element** children only (✅ `assign-coordinates.ts:144`), so text never had a coordinate. **Extended here** with comments.                                          |
| Element-sibling coordinates                    | In a parent with interactive or mixed children, the server already gives every element child a coordinate (✅ `parentHasInteractiveChildren`, `jay-html-compiler-server.ts:859`). So pass 1 can claim every non-`STATIC` element by coordinate.                                            |
| Kindergarten (`kindergarden.ts`)               | Places nodes positionally. `getOffsetFor` counts the _owned_ nodes of earlier groups (✅ `:82-97`) and indexes raw `childNodes` (✅ `:24-29`, `:46`, `:51`). **Does not skip comments.** Every node in the parent must be owned, comments included; pass 2 guarantees that.                |
| Comment skipping today                         | Done only by the **compiler**: template comments are dropped by the element target (✅ `jay-html-compiler.ts:1458`) and the server target (✅ `jay-html-compiler-server.ts:112`). SSR has no comments today.                                                                               |
| Server whitespace                              | Whitespace-only template text is dropped (✅ `jay-html-compiler-server.ts:92`).                                                                                                                                                                                                            |
| Client `if` / `forEach` (`element.ts:731-770`) | Every node is created by a group, so it is owned. A group with zero nodes positions correctly.                                                                                                                                                                                             |

## Questions and Answers

**Q1. If the comment stays, does it change group counts or positions?** Counts, yes: the group owns one
more node, which `getOffsetFor` must count. Positions within a group are unchanged:

- `if` adds and removes by reference: shown gives `[el, c]`, hidden gives `[c]`.
- `forEach` uses positions (✅ `element.ts:438-452`). With the comment kept **last**, a group at
  offset `o` starting as `[c]`:
  1. `ensureNode(a, 0)` → before `childNodes[o]` = `c` → `[a, c]` ✅
  2. `ensureNode(b, 1)` → before `childNodes[o+1]` = `c` → `[a, b, c]` ✅
  3. `moveNode(0, 1)` → `to = 2` (`:52`) → before `childNodes[o+2]` = `c` → `[b, a, c]` ✅
  4. `removeNodeAt(0)` → `childNodes[o]` = `b` ✅

  A negative `atIndex` (`:22`) would count the comment. ✅ No runtime caller passes one.

- A text group owns `[comment, text]`. Its updates touch only the text node.

**Q2. Can `skipFormatting` go?** Pass 2 assigns leftovers in order, and a formatting-whitespace leftover
would shift that. The server drops whitespace-only text (✅ `:92`). (The server script is compiled
from the template for slow and fast alike, Q9.) ⚠️ To check: region bodies and the hand-written runtime
tests. **Decision:** remove it if the suites stay green.

**Q3. Should the client also emit placeholders?** No. On the client every node is owned, so offsets are
already exact. Placeholders would only pay off as a full anchor model (its own DL).

**Q4. Placeholders only between text siblings?** No; always (yoav).

**Q5. Element-only text (`<span>{x}</span>`)?** Unchanged. It uses the element's coordinate, and the text
is its only child: `<span></span>` when empty, with the text node created on adopt. This is not
ambiguous, so it needs no comment.

**Q6. Why give text a coordinate if the absent-child comment already fixes the merge?** Uniformity
(yoav). Every node hydration updates is found by coordinate, and the positional walk shrinks to static
text, which never updates. Empty text needs no special placeholder: the comment is there, and no text
node follows it.

**Q7. Comment format.** `jc:` + coordinate. Coordinates repeat across forEach items (DL#126), but each
scan covers one parent element's direct children, where a coordinate is unique. An `html-string`
binding must be the sole child of its parent, so its content never sits among `adoptDynamicElement`
children.

**Q8. Which text gets a comment?** Exactly the text the hydrate target adopts with `adoptText` in an
`adoptDynamicElement` parent: text with interactive bindings (the DL#242 test). Fast-only dynamic text
is `STATIC` on both sides: no comment, matched as a leftover.

**Q9. Where does a slow conditional's placeholder come from?** From the server script, the same way
as a fast one. Both the hydrate module and the server script are generated from the **template**, not
from the slow-rendered jay-html (yoav). This keeps one hydrate script for pages with params, and lets
a page update without generating and compiling TS.

- ✅ `build/dev/pre-rendered/text-adoption/page.server-element.ts:329` still contains
  `if (vs.slowHidden) {…}`, evaluated at request time.
- The slow-rendered `page.jay-html` beside it (where the `if` is already removed) does not feed the
  server script.

So the `else { '<!--jc:COORD-->' }` branch covers slow and fast conditionals alike, and the slow render
transform needs no change.

A slow `if` that is **true** at SSR hydrates correctly through its `viewState.slowHidden` guard (✅
`c-slow-if-true` passes), so slow values reach the guard.

**Q10. Which index should the text coordinate use?** Element coordinates are template positions among
**element** siblings (✅ `assign-coordinates.ts:144`, `:195`). Kindergarten groups are template
positions among **all** children, text included. `…/tN` (N = index among text siblings) mirrors the
element scheme. The alternative is the group index (`…/t<i>`, where i is the child's position in
`children`), which would let the runtime check a text entry against its own group. **Decision
(yoav): the template index, `…/tN`.** Kindergarten is not part of coordinates.

**Q11. Do we strip template comments, and is that enough?** We strip them: the parser drops them, so
the element target's `case NodeType.COMMENT_NODE` (`jay-html-compiler.ts:1458`) and the server's
non-text/element branch (`:112`) never see one. It is not enough, because the texts around a dropped
comment stay separate template nodes while the browser merges them. **Decision:** after parsing,
normalize each element's children by merging adjacent text nodes. This is a parser step, not a runtime
mechanism. With it, `head <!-- note --> {label}` becomes one text node `head  {label} ` with one
accessor; `{label}<!-- note -->{empty}` becomes one text child, adopted by element coordinate. Text
indexes (`…/tN`, Q10) count the merged nodes.

## Design

### Parser (`jay-html-parser.ts`)

After each `parse(html)` (`:1301`, `:1445`), walk the tree and merge every run of adjacent text nodes
into one (the concatenation of their raw text). All targets (element, hydrate, server, react, the slow
render) then see the browser's text structure.

### Compiler, shared

`textCoordinate(base, n)` → `` `${base}/t${n}` ``, where `n` counts significant text children
(non-whitespace), in template order. Both targets call it while iterating the same `childNodes`.

### Server target (`jay-html-compiler-server.ts`)

| Child                                      | Today                        | New                                                        |
| ------------------------------------------ | ---------------------------- | ---------------------------------------------------------- |
| `if` (`:136-153`)                          | `if (c) { … }`               | `… } else { '<!--jc:${coord}-->' }`                        |
| `forEach` (`:156-195`)                     | `for (const x of arr) { … }` | the loop, then `if (!arr.length) '<!--jc:${itemCoord}-->'` |
| interactive dynamic text in a mixed parent | `escapeHtml(String(e))`      | `'<!--jc:${textCoord}-->' + escapeHtml(String(e))`         |

The headless-instance `if` (`renderServerHeadlessInstance`) needs the same `else` branch (in scope,
✅ `c-component` fails today). ⚠️ To check: async `when-*` groups.

### Hydrate target (`jay-html-compiler-hydrate.ts`)

- `hydrateConditional(cond, adoptExisting, createFallback, "S0/0/8/1")`.
- `adoptText(accessor, "S0/0/8/t0")` for text in a mixed parent (`renderDynamicElementTextChild`).
- Guarded non-interactive conditional (`:303`): `...(c ? [adoption] : [STATIC])`.

### Runtime (`hydrate.ts`)

```ts
export function hydrateConditional<ViewState>(
  condition: (vs: ViewState, ...parents: any[]) => boolean,
  adoptExisting: () => BaseJayElement<ViewState>,
  createFallback: (() => BaseJayElement<ViewState>) | undefined,
  coordinate: string,
): DynamicChild<ViewState>;

export function adoptText<ViewState>(
  accessor: TextAccessor<ViewState>,
  coordinate: string, // an element holding only this text, or a `…/tN` text coordinate
): BaseJayElement<ViewState>; // the `/tN` form also carries _setGroup

// _setGroup helper for an absent if/forEach and for text: the `jc:` comment among the direct children.
function findCoordinateComment(parent: Element, coordinate: string): Comment | undefined;
```

`adoptDynamicElement(coord, attrs, children, ref)`:

1. **Pass 1, by coordinate.** For each child:
   - `_setGroup` (`if`, `forEach`, `/tN` text): it adds its nodes to its group. That is the adopted
     element(s); or, for an absent child, its comment; or, for text, `[comment, comment.nextSibling]`
     when that sibling is a text node, otherwise a new text node inserted after the comment (empty at
     SSR).
   - Adopted element or component: its group owns the direct child of `element` that contains
     `child.dom`.
2. **Pass 2, leftovers.** `STATIC` entries take the unowned nodes in order, one each.
3. **Mismatch warnings:** a coordinate comment that isn't found; a different number of leftovers than
   `STATIC` entries.

```mermaid
flowchart LR
  P1["pass 1: by coordinate"] --> E["elements: jay-coordinate attr"]
  P1 --> A["absent if / forEach: jc comment"]
  P1 --> T["dynamic text: jc:…/tN comment + next text"]
  E --> P2["pass 2: STATIC take leftovers in order"]
  A --> P2
  T --> P2
```

## Scope pre-mortem — not handled

- **Client anchor model** (Q3): deferred.
- **Headless-instance `if`:** **in scope** (✅ `c-component` fails the same way). The server path is
  `renderServerHeadlessInstance`.
- **Slow conditionals:** in scope; the same server `else` branch (Q9). Slow-true passes today.
- **Async `when-*` groups:** check whether they sit among `adoptDynamicElement` children. Include them
  or defer them explicitly in the implementation results. Not on the smoke page yet.
- **Coordinate-based `adoptElement` parents** (no interactive or mixed children): unchanged. Any comment
  there is inert.
- **Secure (sandbox) target:** no SSR, so not affected. ⚠️ Confirm.
- **Comment-stripping HTML minifiers / CDNs** (accepted risk, yoav): coordinates in comments do not
  survive a minifier that removes comments (Cloudflare's former Auto Minify is the known case). Jay's
  build does not minify HTML (✅ grep of jay-stack and compiler packages). React's SSR has the same
  exposure through its `<!-- -->` text separators. Mitigations: the "coordinate comment not found"
  warning, and a line in the agent-kit deploy guide.
- **Headless instance whose body is one element plus loose top-level text** (`<jay:x>text <b/></jay:x>`):
  `ensureSingleChildElement` (`jay-html-helpers.ts:79`) returns the single element without wrapping.
  Multi-root bodies are wrapped in `display: contents`, so they are fine. Check what happens to the loose
  text; fix it or defer it in the results.

## Implementation Plan

Staged; each stage is green on its own and shrinks the `/text-adoption/` failures:

| Stage | Change                                                        | Fixes                                                          |
| ----- | ------------------------------------------------------------- | -------------------------------------------------------------- |
| a     | merge adjacent template text nodes after parsing (Q11)        | the 3 comment cases                                            |
| b     | absent-child `jc:` comments + `hydrateConditional` coordinate | absent `if` / `forEach`, fast / slow / component `if`, `a z12` |
| c     | text coordinates + the simplified two-pass walk               | removes DL#242's positional text rules and `_claim`            |

Steps:

1. **Tests first.**
   - Runtime: SSR DOM with comments for the three cases; a false-at-SSR `if` re-shown before its
     comment; the empty-forEach position trace (Q1); empty-at-SSR text (comment with no text after it);
     warnings for a missing comment and for a leftover-count mismatch.
   - Compiler fixture `conditions/text-beside-false-conditional` (element / hydrate / server).
   - Compiler fixture `basics/comment-between-texts` (element / hydrate / server): the three comment
     cases compile to one text node each.
2. **Compiler:** merge adjacent text nodes after parsing (Q11); `textCoordinate` helper; server comments; hydrate coordinate arguments and the guarded
   `[STATIC]`.
3. **DL#183 alignment test:** every hydrate text coordinate and absent-child coordinate must appear as a
   `jc:` comment in the server code.
4. **Runtime:** `findCoordinateComment`; the two-pass `adoptDynamicElement`; one `adoptText`. Remove
   `_claim`, `passedLaterGroup`, and (Q2) `skipFormatting`.
5. **Goldens:** hydrate goldens (new arguments), server goldens (`else` / empty / text comments), and
   dev-server expected HTML.
6. **Live check:** the smoke `/text-adoption/` Playwright script (all cases × 6 steps) and a sweep of
   all smoke pages with no hydration warnings.

## Verification

- **Success criteria (yoav): the smoke suite's `/text-adoption — hydration (DL#242 / DL#243)` block**
  (`examples/jay-stack/smoke-test/test/smoke.test.ts`, `registerTextAdoptionHydrationTests`), run in
  both dev and production self-hosted modes.
  - It drives the page in Playwright through 4 ViewStates (6 Steps plus a `+1` click), compares all
    30 cases, and asserts no `[jay hydration]` warnings and no console or page errors.
  - Before this DL: 8 failing tests per mode (6 steps, the button, the warnings), the same merge cases
    in both modes. Kept failing on purpose until DL#243 lands.
- Fixture with a false-at-SSR conditional between texts hydrates and re-shows in order.
- All suites green: runtime, compiler-jay-html, dev-server, secure, component, stack-client-runtime,
  stack-cli, smoke.

## Trade-offs

- **+** One model: every hydrated node is found by coordinate. The positional rules of DL#102 and
  DL#242 go away. Mismatches warn instead of silently corrupting the DOM.
- **+** No client change, no comment skipping, no change to `buildCoordinateMap`.
- **−** SSR grows by about 15–20 bytes per false `if`, empty `forEach`, and interactive dynamic text in
  a mixed parent, plus one comment node in the DOM for each.
- **−** Hydrate goldens with conditionals or mixed text change (new arguments).
- **−** SSR DOM and client-rendered DOM differ by these comments. That is harmless (each side is
  self-consistent), but visible in devtools.

## Implementation Results

All three stages built; the work is uncommitted for review.

**Success criteria met.** The smoke `/text-adoption — hydration (DL#242 / DL#243)` block passes in dev and
production self-hosted modes. Smoke suite 116/116 (it was 100 ✓ / 16 ✗).

| After stage | `/text-adoption/` cases failing (live, Playwright) | Hydration warnings |
| ----------- | -------------------------------------------------- | ------------------ |
| (before)    | 11 of 30                                           | 2                  |
| a           | 9 (both dynamic comment cases fixed)               | 2                  |
| b           | 0                                                  | 0                  |
| c           | 0 (simplification, no behavior change)             | 0                  |

Tests: runtime 321 ✓ (3 skipped), compiler-jay-html 811 ✓ (4 skipped), dev-server 820 ✓, secure 106 ✓,
component 61 ✓, stack-client-runtime 35 ✓, stack-cli 232 ✓, smoke 116 ✓, fake-shop 9 ✓,
design-system-demo 9 ✓. Type checks clean (runtime, compiler-jay-html, dev-server, smoke-test).
Playwright sweep of all 26 smoke pages: no hydration warnings (only `/throw-error/`'s intentional 500).

**Shipped.**

- Parser: `mergeAdjacentTextNodes` after `parse(html)` (`jay-html-parser.ts`).
- Server: `else { w('<!--jc:COORD-->') }` for `if` and the headless-instance `if`; `if (arr.length === 0)`
  comment after a `forEach`; `<!--jc:P/tN-->` before an interactive text among element siblings.
- Compiler shared: `textCoordinate(text, interactivePaths)`, used by both targets.
- Hydrate: `hydrateConditional(…, coordinate)`; `adoptText(accessor, 'P/tN')`; a non-interactive guarded
  conditional under `adoptDynamicElement` is `cond ? adoption : STATIC` (flag `positionalChild`).
- Runtime (`hydrate.ts`): `collectCoordinateComments` once per `adoptDynamicElement`;
  `_setGroup(group, comments)`; `claimCoordinateComment`; one `adoptText(accessor, coordinate)`; two-pass
  walk (pass 1 by coordinate, pass 2 `STATIC` takes leftovers). Removed: `ClaimingChild` / `_claim`,
  positional `adoptText(accessor)`, `passedLaterGroup`, `skipFormatting` (Q2: suites green without it).
- Tests: fixture `basics/comment-between-texts`; DL#183 alignment extended to coordinate comments (6
  fixtures); runtime tests for the forEach comment trace, insert-before-comment, missing comment, text
  mismatch, empty text; agent-kit `devops/serving-modes.md` note on comment-stripping.

**Deviations.**

1. **Stage b alone fixes every live case.** The absent-child comment is what separates texts; stage c
   (text coordinates) is the planned simplification, not a fix (as Q6 said).
2. **Guarded conditional emits a ternary, not `[STATIC]`.** `...(c ? [x] : [STATIC])` widens to
   `symbol[]` and fails type checking; a single entry needs no spread. `adoptElement` children do not
   accept `STATIC`, so the ternary is emitted only under `adoptDynamicElement` (`positionalChild`).
3. **Merged comment texts collapse whitespace** like any template text (`head <!-- n --> {label}` →
   `head ${label} `), consistently on all targets.
4. **`adoptText` warns on any DOM/accessor mismatch** (`DOM text "…" is not "…"`), not only on a missing
   node. New warning: `adoptDynamicElement "C": N unclaimed DOM nodes for M STATIC entries`.
5. **Headless-instance comment** uses the instance coordinate (`<!--jc:S0/0/28/button:AR0-->`).
6. **Goldens.** Compiler 32 files, dev-server 23 files (formatting noise from `UPDATE_FIXTURES`
   normalized away). Two compiler goldens that the regeneration script rewrote for unrelated reasons were
   restored.

**Deferred (recorded, not done).**

- Async `when-*` among `adoptDynamicElement` children: the hydrate target emits nothing for an async
  element (`jay-html-compiler-hydrate.ts:593`), so each one becomes a `STATIC`; if the SSR node count
  differs, the new leftover warning fires. No smoke page has this shape.
- Headless-instance body with one element plus loose top-level text (`ensureSingleChildElement`).
- Client anchor model (Q3): **not needed** (yoav, 2026-12-06). Client-rendered nodes are all owned,
  so Kindergarten offsets are exact; nothing planned needs anchors.
- Async `when-*`, headless loose text and the text-binding regex: **DL#244**.
