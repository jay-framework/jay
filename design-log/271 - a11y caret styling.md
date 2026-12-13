# Design Log #271 — a11y: caret styling (`caret-*`)

Status: **[Implemented]**. Builds on DL#244 (focus rules, CSS flattening, `allow-<rule-id>` suppression) and DL#252 (reduced motion). Number note: #266–#268 are taken on `main`, #269–#270 by open branches.

## Decisions for the Implementer (TL;DR)

> **Revised 2026-12-13 — read [Revision 2](#revision-2-after-the-plain-a11y-review) first.** It widens items 1, 2, 5 and 6 below and supersedes Q2 and Q4; contrast and caret animation move to DL#272. The text below is kept as history.

1. **One new warning, `caret-hidden`**, in `@jay-framework/a11y-validator`: a `caret-color` (or the `caret` shorthand) whose value is fully transparent. Fires in page CSS (linked, head, body `<style>`) and in a static inline `style="…"`. Any selector: `caret-color` is inherited, so `body { caret-color: transparent }` hides every caret.
2. **"Fully transparent" is static and literal only**: `transparent`; hex with zero alpha (`#xxx0`, `#xxxxxx00`); a colour function whose alpha is `0` / `0%` (`rgb(… / 0)`, `rgba(…, 0)`, `hsl`/`hsla`/`hwb`/`lab`/`lch`/`oklab`/`oklch` with `/ 0`). `var(--x)`, `currentColor`, `auto`, `color-mix()` and any other value do not fire.
3. **Severity `warning`** (like every DL#244 focus rule): hiding the native caret is legitimate when the widget draws its own (code editors, OTP inputs with a drawn cursor). Suppress per page with `a11y: { allow-caret-hidden: true }`.
4. **Lives in a new `lib/validators/caret-rules.ts`**, called from `checkFocusAndDialogs` (`focus-rules.ts:40-60`) with the **same** `rules` array and `report` function. No second CSS parse, and DL#266's per-run cache (if it lands) covers it for free.
5. **No rule for `caret-animation`.** My earlier backlog note ("warn on `caret-animation: manual`") was wrong: `manual` only stops the blink, and a non-blinking caret is what many users ask their OS for. The risk is a _custom_ blink (flashing, ignoring user settings), which needs at-rule context the flattener drops (see Q3). Guide only.
6. **No rule for contrast or `caret-shape`.** Contrast needs resolved colours (vars, backgrounds); `caret-shape` is experimental, Chromium-only behind a flag. Guide only.
7. **Guide**: a new `## Text caret` section in `agent-kit/designer/focus-and-dialogs.md` (next to "Focus rings") plus a `### caret-hidden` entry under "Warnings".
8. **Docs**: a row in the DL#147 catalog, an index entry.

## Background

Sara Soueidan, "The CSS caret-* properties and custom caret accessibility" (16 Nov 2026), read 2026-12-10. Main points used here:

- The text insertion caret is a focus indicator: it shows _that_ a field has focus and _where_ typing goes. When other focus styles are removed, it may be the only indicator pointer users get.
- `caret-color` defaults to `currentColor`. Keep 3:1 against adjacent colours (WCAG 1.4.11) unless another indicator passes.
- `caret-animation: auto | manual` (experimental, Chromium) — `manual` disables the default blink so an author can animate it. Rapid custom blinking risks WCAG 2.3.1; `prefers-reduced-motion` is not enough because there is no caret-specific media query, and author styles override OS caret settings (macOS "Prefer non-blinking cursor", Windows blink rate/thickness; EN 301 549 9.7 / 11.7).
- `caret-shape: auto | bar | block | underscore` (experimental) — `block` uses transparency and can lower contrast.

MDN (read 2026-12-10): `caret-color: auto | <color>`, Baseline since 2020. `caret` shorthand: `<caret-color> || <caret-animation> || <caret-shape>`, omitted longhands reset to `auto`.

## Problem

`caret-color: transparent` is a common copy-paste pattern (fake selects, OTP boxes, "clean" inputs). Combined with removed outlines — which DL#244 already catches — the user cannot see where they type. Nothing in the validator or the guides mentions the caret today (repo grep for `caret` in `.css`/`.jay-html`: 0 hits ✅).

WCAG mapping, honestly: hiding the caret alone is **not** a guaranteed 2.4.7 failure (a visible focus ring may remain). It removes the position indicator and often the last focus indicator. So: warning, best practice, related to 2.4.7 Focus Visible and 1.4.11.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                      | Where                                      | Solves / constrains                                                                                                                        |
| -------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `checkFocusAndDialogs` + `report(rule, …)` with `allow-<rule>` | `focus-rules.ts:40-60` ✅                  | **Reused.** Same suppression and guide suffix.                                                                                             |
| `flattenAll(collectCssSources(ctx))`                           | `focus-rules.ts:57`, `flat-rules.ts:34` ✅ | **Reused** — page CSS with nesting resolved, source + line.                                                                                |
| At-rules kept "as if unconditional"                            | `flat-rules.ts:54` ✅                      | Constrains: no `@media` context → cannot tell a gated custom caret animation (Q3).                                                         |
| `parseInlineStyle`                                             | `flat-rules.ts:88` ✅                      | **Reused** for inline `style`.                                                                                                             |
| `valueTokens` drops parenthesised content                      | `flat-rules.ts:97-108` ✅                  | Constrains: it erases `rgba(…,0)`. Shorthand parsing needs a top-level split that keeps functions (small local helper).                    |
| `locationPrefix`                                               | `css-sources.ts:124` ✅                    | **Reused** for `[./styles.css line 12]` prefixes.                                                                                          |
| `outline-*` rules                                              | DL#244                                     | Adjacent: outline removal is already covered; this adds the second indicator. No overlap — different property.                             |
| Reduced motion                                                 | DL#252, design-system-validator            | Adjacent: counts only movement; colour/blink animation is out of its scope by design (TL;DR 5 there). Does not cover a custom caret blink. |
| DL#266 CSS cache                                               | other branch, [Design]                     | Constrains placement: call inside `checkFocusAndDialogs` with the shared `rules`, don't parse again.                                       |

**Null hypothesis** (guide only, no rule): the guide prevents new code written by agents that read it, but does not catch pasted CSS or old pages. A one-property literal check is cheap (no new infra) and has ~zero false-positive surface → the rule is worth it. For `caret-animation` / contrast / shape the null hypothesis **holds**: guide only.

## Questions and Answers

**Q1. Warning or error?** — Warning. Legitimate uses exist (drawn caret), and the property alone does not prove a WCAG failure. Matches DL#244.

**Q2. Only text-entry selectors (`input`, `textarea`, `[contenteditable]`) or any selector?** — Any. The property is inherited; `body`/`.form`/`*` hide carets in every field below. A selector filter would miss the commonest case.

**Q3. Custom caret animation rule?** — Deferred. A rule would need "is this `animation` inside `@media (prefers-reduced-motion: no-preference)`", but `flat-rules.ts:54` drops at-rule context, and even a gated blink still overrides OS caret settings. Revisit if real pages show it; it would need at-rule context in `FlatRule` (own DL, coordinate with DL#266).

**Q4. Fire on `caret-color: var(--x)` when `--x` is transparent?** — No (⚠️ limit, listed in the guide). Resolving custom properties is the design-system validator's job (DL#174).

**Q5. `input[readonly]` / `type="password"`?** — Fire anyway. A readonly field that hides its caret is usually a fake select; it must then show a focus ring, which the author confirms by suppressing.

## Design

```mermaid
flowchart LR
  A[checkFocusAndDialogs] --> B[flattened rules]
  A --> C[elements]
  B --> D[checkCaretHidden]
  C --> D
  D -->|caret-color / caret is fully transparent| E[report 'caret-hidden']
```

```ts
// lib/validators/caret-rules.ts
export function checkCaretHidden(rules: FlatRule[], elements: any[], report: Report): void;
export function isFullyTransparent(color: string): boolean; // exported for tests
function caretColorOf(decl: CssDeclaration): string | undefined; // longhand, or the colour token of `caret`
```

- Declarations checked: `caret-color`, and `caret` (shorthand — the token that is not `auto|manual|bar|block|underscore` and not a global keyword is the colour).
- Last declaration wins inside one rule (`lastDeclaration`, `flat-rules.ts:80`), so `caret-color: transparent; caret-color: red` does not fire.
- Inline: `staticAttribute(el, 'style')` on any element; bound styles (`style="{…}"`) are skipped.
- Messages:
  - CSS: `${locationPrefix} ${selector} { caret-color: transparent } hides the text caret.`
  - Inline: `<${tag} style="…"> hides the text caret.`
  - Suggestion: `The caret shows where typing goes and is often the only focus indicator in a text field. Remove it, or keep a visible :focus-visible ring if the widget draws its own caret.` + suppression + `FOCUS_GUIDE` (added by `report`).

## Scope pre-mortem (what this will not handle)

| Gap                                                 | Decision                                      |
| --------------------------------------------------- | --------------------------------------------- |
| Custom properties / `color-mix(… transparent 100%)` | Not handled; guide limit (Q4).                |
| Custom caret animation, flashing, OS caret settings | Guide only (Q3).                              |
| Caret contrast vs background                        | Guide only (needs resolved colours).          |
| `caret-shape: block` contrast                       | Guide only (experimental).                    |
| A JS-set caret (`el.style.caretColor = …`)          | Not handled; same as DL#244's CSS-only scope. |
| Component CSS vs page CSS                           | Same sources as DL#244 (`collectCssSources`). |

## Implementation Plan

1. Tests first, red: new `describe('DL#271 caret-hidden')` in `test/validators/focus-and-dialogs.test.ts`, add `'caret-hidden'` to `RULE_MESSAGES`. Full `toEqual` on findings; no `toContain`.
2. `lib/validators/caret-rules.ts` + one call in `checkFocusAndDialogs`.
3. Guide: `## Text caret` + `### caret-hidden` in `focus-and-dialogs.md`.
4. DL#147 row, index entry → **[Implemented]**.
5. Scan all `.jay-html` (expect 0 findings), `yarn confirm`, Implementation Results.

## Examples

```css
/* ❌ caret-hidden */
.otp input {
  caret-color: transparent;
}
body {
  caret: rgb(0 0 0 / 0) manual;
}

/* ✅ */
.otp input {
  caret-color: var(--accent);
} /* not checked statically; keep 3:1 */
.editor {
  caret-color: transparent;
} /* + a11y: { allow-caret-hidden: true } and a drawn caret + :focus-visible ring */
input {
  caret-animation: manual;
} /* no blink: fine */
```

## Trade-offs

- Literal-only detection misses vars, but never guesses — no false positives from theme tokens.
- One more warning on a rare pattern; cost is ~60 lines and no new infrastructure.

## Verification Criteria

- Each fire/no-fire case in TL;DR 2 has a test (longhand, shorthand, hex alpha, functional alpha, `/ 0%`, var, currentColor, `auto`, red, last-declaration-wins, inline static, inline bound, suppression, nested selector, `@media` block).
- Findings carry `[source line N]` like DL#244.
- 0 findings on all repo `.jay-html`; `yarn confirm` passes.

---

## Revision 2 (after the Plain A11y review)

Added 2026-12-13, before any code. Nothing above is deleted; where this section disagrees, this section wins.

### Input

Plain A11y (browser extension, same author, TASK-28, v0.2.2) already ships three caret checks on computed styles: `plain-caret-hidden`, `plain-caret-contrast`, `plain-caret-animation`, all "needs review" (= our warning). Lessons that apply to a static check:

- **Normalise alpha in every colour form.** Their known gap: `color(srgb … / 0)`, `oklch(… / 0)` and `color-mix(…, transparent 100%)` slip through.
- **Check only fields that have a caret** (text-like `input`, `textarea`, `contenteditable` root). A `button` or checkbox with `caret-color: transparent` changes nothing.
- **`var()` matters.** The browser resolves it for them; we must do it ourselves or miss design-system pages.
- **"Cannot tell" findings** suit a manual-review list, not a build validator → we stay silent when we cannot resolve a value.

### Revised decisions (`caret-hidden`, a11y-validator)

R1. **Alpha in every form** (supersedes TL;DR 2): `transparent`; `#rgba` / `#rrggbbaa` with zero alpha; any colour function with alpha `0` / `0%` — `rgb`/`rgba`/`hsl`/`hsla` (comma or slash syntax), `hwb`, `lab`, `lch`, `oklab`, `oklch`, `color(<space> … / 0)`; and `color-mix(…)` whose every non-`transparent` component has weight `0%` (the common case: `color-mix(in srgb, red, transparent 100%)`). Still no fire: `currentColor`, `auto`, a visible colour, anything unparseable.

R2. **`var()` resolution from the page's own CSS** (supersedes Q4). Collect every `--name: value` declaration from the flattened rules (`ownDeclarations` keeps custom properties, `flat-rules.ts:70-77` ✅). `var(--x)` / `var(--x, fallback)` is transparent if **any** definition of `--x` is transparent after resolution (that theme hides the caret), or `--x` is never defined and the fallback is transparent. One level of nesting (`--a: var(--b)`) is followed; cycles stop. Message names the variable: `caret-color: var(--caret) (= transparent)`.

R3. **Only rules that can reach a caret** (supersedes Q2). Skip a selector whose last compound has a tag that never shows a caret: `button`, `select`, `img`, `a`, `option`, or `input` with a static `[type=…]` of `checkbox|radio|range|color|file|submit|button|reset|image|hidden`. Every other selector (`.otp`, `body`, `*`, `input`, `[contenteditable]`) still fires — `caret-color` is inherited, so containers matter.

R4. **Inline style only where a caret can show:** the element is a text-like field (`input` with no `type` or `text|search|email|url|tel|password|number`, `textarea`, `[contenteditable]` ≠ `false`) **or contains one**. A bound `style="{…}"` is skipped.

R5. **Contrast and caret animation move to DL#272** (supersedes TL;DR 5–6 for those two). `design-system-validator` already has a static cascade with `var()` (`css-cascade.ts:244-282` ✅), a contrast formula (`token-matcher.ts:439-446` ✅) and reduced-motion gating (`design-reduced-motion.ts:335-350` ✅). Rebuilding them here would duplicate three mechanisms.

R6. Unchanged: warning, `allow-caret-hidden`, new `caret-rules.ts` called from `checkFocusAndDialogs` with the shared `rules`, guide section, DL#147 row.

### Revised Q&A

**Q6. Why not reuse `resolveCascade` for `var()` here too?** — It lives in another plugin and matches selectors to elements; `caret-hidden` needs only "is any definition of `--x` transparent", which is a map over declarations already parsed (≈15 lines). A dependency a11y-validator → design-system-validator is not worth it. ⚠️ If a third consumer appears, move a shared `resolveVar` to a common package (own DL).

**Q7. `var()` defined in a component's CSS but used on the page?** — Not seen (same sources as DL#244). Documented limit.

### Revised scope pre-mortem

| Gap                                                             | Decision                                                                   |
| --------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Custom properties set from JS / inline `style="--x: …"`         | Not resolved; limit in guide.                                              |
| `color-mix()` with partial weights (`transparent 90%`)          | Not transparent → no fire (it is visible, just faint). Contrast is DL#272. |
| Inherited caret via a container whose subtree has no text field | Fires (selector-level check cannot know). Suppress.                        |

### Revised verification (adds to the list above)

- Tests for: `color(srgb 0 0 0 / 0)`, `oklch(0 0 0 / 0%)`, `hsla(0, 0%, 0%, 0)`, `color-mix(in srgb, red, transparent 100%)`, `color-mix(in srgb, red 50%, transparent)` (no fire), `var(--c)` with `--c: transparent`, `var(--c)` with one theme transparent, `var(--missing, transparent)`, `--a: var(--b)` chain, cycle, `button { caret-color: transparent }` (no fire), `input[type=checkbox]` (no fire), inline on `<div>` containing `<input>` (fires), inline on `<div>` with no field (no fire).

---

## Implementation Results

Implemented 2026-12-13 on `feat/a11y-caret-styling` (rebased on `main` after PR #247 merged).

**Renumbering.** Drafted as #268/#269; `main` took #266–#268 and open branches hold #269–#270, so this log is #271 and the split-off log is #272. No merged log was touched.

**Code**

- `lib/validators/caret-rules.ts` (new): `checkCaretHidden(rules, elements, report)`, `isFullyTransparent(colour)` (R1), a page custom-property map with nested `var()` and cycle stop (R2), `canReachCaret(compound)` (R3), `isTextField(el)` (R4).
- `lib/validators/focus-rules.ts`: exports `Report`; `checkFocusAndDialogs` calls `checkCaretHidden` with the already flattened `rules` (no second parse).

**Tests** — `test/validators/focus-and-dialogs.test.ts`, `describe('DL#271 caret-hidden')`, full `toEqual` on findings, no `toContain`.

- Red phase: 47 failed / 102 passed (all new cases that expect a finding failed; the no-fire cases passed trivially).
- Green: package **444/444**, `tsc --noEmit` clean, Prettier clean.

**Docs** — `agent-kit/designer/focus-and-dialogs.md`: `## Text caret`, `### caret-hidden`, a known-limits bullet. DL#147: one row + one paragraph (additions only). Index row.

**Repo check** — `caret` appears in none of the 764 tracked `.css` / `.scss` / `.jay-html` files, so the rule cannot add findings to the repo (0 by construction).

### Deviations

1. **`!important` is not echoed in the message.** postcss keeps `!important` out of the declaration value, so `caret-color: transparent !important` is reported as `caret-color: transparent`. The `!important` case moved from the `it.each` table to its own test that states this.
2. **`caret` shorthand colour token**: any token that is not `auto|manual|bar|block|underscore` or a CSS-wide keyword is the colour. A shorthand with no colour resets the colour to `auto`, so a later `caret: manual` cancels an earlier transparent `caret-color` (tested).
3. **`color-mix()` weights**: both weights missing → 50/50, one missing → 100% minus the other; transparent only when every non-transparent component weighs 0%.
4. **A dynamic `type="{kind}"` input counts as a text field** for inline styles (it may be one).

### Repo-wide checks (2026-12-13)

- `yarn confirm`: rebuild passed; it stopped at `build:check-types` on a **pre-existing** error outside this change — `stack-server-runtime/test/error-view-state.test.ts(141,52)`: `Property 'entries' does not exist on type 'Headers'` (from the DL#265 commit on `main`).
- Remaining steps run separately: type check of every package (no stop on first error) → only that same error; `yarn test` → 4300 passed, 1 expected fail, 11 skipped, **5 failed, all in `@jay-framework/dev-server`**: `vite-factory.test.ts` (DL#266 deps cache) and 4 `dev-server.test.ts` timeouts. `vite-factory.test.ts` fails the same way with this change stashed (clean `main`), and `dev-server` does not depend on either validator. The 4 timeouts were not re-run in isolation (the run took over an hour, the machine likely slept).
- Prettier: all changed files clean. 10 generated files rewritten by the build (`.d.ts`, `expression-parser.cjs`) were reverted.
