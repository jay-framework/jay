# Design Log #272 — design-system-validator: caret contrast and caret animation

Status: **[Implemented]**. Split from DL#271 (Revision 2, R5). Builds on DL#151 (design-system validator), DL#252 (reduced motion), DL#188 (cascade includes `<body>`).

## Decisions for the Implementer (TL;DR)

1. **Two warnings in `@jay-framework/design-system-validator`**, extending two existing validators — no new validator, no new infrastructure:
   - **`caret-contrast`** inside `validateContrast` (`design-contrast.ts`): a text field's own caret colour has contrast **below 3:1** against its background (WCAG 1.4.11).
   - **`caret-animation`** inside `validateReducedMotion` (`design-reduced-motion.ts`): an `animation` that runs `@keyframes` changing `caret-color` (or `caret`) and is **not gated** for reduced motion (WCAG 2.3.1 risk; user blink settings).
2. **Same gates as their hosts.** `caret-contrast` runs only when `DESIGN.md` has `require-contrast-aa` (like text contrast) and honours the existing allow mark (`ResolvedStyle.allowed`). `caret-animation` runs on pages only and is suppressed with `design-system: { allow-caret-animation: true }`.
3. **`caret-contrast` checks only text-like fields** (`input` with no `type` or `text|search|email|url|tel|password|number`, `textarea`, `[contenteditable]` ≠ `false`). Caret colour = the field's own `caret-color`, else the nearest ancestor's (it is inherited; the cascade does not inherit, so we walk up). Background = the field's own `background-color`/`background` colour, else the nearest ancestor's. **Skip** (silence, not a finding) when the caret is `auto`/`currentColor`/same as `color` (text contrast covers it), fully transparent (DL#271 `caret-hidden` owns it), unparseable, or no opaque background is found.
4. **Alpha**: a semi-transparent caret is blended over the background before the ratio. A semi-transparent background or a `background-image` → skip.
5. **Colour parsing**: extend the local `resolveColorValue` (`design-contrast.ts:6-18`, today hex + `rgb()` without alpha) to return RGBA for hex (3/4/6/8), `rgb`/`rgba`, `hsl`/`hsla`, named `transparent`. Other forms (`oklch`, `color()`, `color-mix`) → skip. ⚠️ Text contrast also benefits; its behaviour for already-parsed values does not change.
6. **`caret-animation` reuses `ungatedRules`** (`design-reduced-motion.ts:335-350` ✅): `matches` = an `animation`/`animation-name` declaration naming a caret keyframe; override props `animation`, `animation-name` with value `none`. Gated = inside `@media (prefers-reduced-motion: no-preference)` or overridden later under `reduce` — exactly DL#252's definition.
7. **Bare `caret-animation: manual` never fires.** It only stops the blink, which many users want.
8. **This is a deliberate exception to DL#252 TL;DR 5** ("opacity/colour fades never trigger a rule"). A caret blink is a flashing hazard and overrides OS blink settings, not a decorative fade. DL#252 is not edited; this log records the exception.
9. **Docs**: sections in `agent-kit/designer/reduced-motion.md` and `design-system.md` (contrast), DL#147 rows, index.

## Background

See DL#271 Background (Sara Soueidan's article, MDN) and Revision 2 (Plain A11y's computed-style checks). Plain A11y walks parents for the background and blends transparent layers; it marks a bare `caret-animation: manual` for review because it cannot see `@keyframes`. A static validator can see them, so it can be more precise.

## Problem

1. A custom caret colour that is too light (or too dark in a dark theme) makes the insertion point — often the only focus indicator in a field — hard to see. Text contrast (`design-contrast`) does not look at `caret-color`.
2. A custom caret blink built with `caret-animation: manual` + `@keyframes { caret-color }` runs for everyone, including people who turned blinking off in their OS. DL#252 ignores colour animations by design.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                    | Where                                                           | Solves / constrains                                                                                                                                                                 |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolveCascade(cssSources, root)`                                           | `css-cascade.ts:244-282` ✅                                     | **Reused.** Per-element styles with `var()` resolved. Does **not** inherit (no `inherit` handling found by grep ✅) → we walk ancestors ourselves for `caret-color` and background. |
| `validateContrast`                                                           | `design-contrast.ts:33-78` ✅                                   | **Host.** Gate `require-contrast-aa`, `.allowed`, finding shape. Uses only `ctx.css` (not body `<style>`) — inherited limit.                                                        |
| `relativeLuminance`, `contrastRatio`, `hexToRgbValues`                       | `token-matcher.ts:429-450` ✅                                   | **Reused.**                                                                                                                                                                         |
| `resolveColorValue`                                                          | `design-contrast.ts:6-18` ✅                                    | **Extended** (TL;DR 5).                                                                                                                                                             |
| `validateReducedMotion`, `SUPPRESS_KEYS`                                     | `design-reduced-motion.ts:25-55` ✅                             | **Host.** New key `caretAnimation: 'allow-caret-animation'`.                                                                                                                        |
| `collectKeyframes`, `ungatedRules`, `isInNoPreference`, `overriddenInReduce` | `design-reduced-motion.ts:94-104, 157-159, 193-208, 335-350` ✅ | **Reused** — a second keyframe map (`caretKeyframes`) built the same way.                                                                                                           |
| `animationNames(decl)`                                                       | `design-reduced-motion.ts:240` ✅                               | **Reused** to read names from `animation` / `animation-name`.                                                                                                                       |
| DL#271 `caret-hidden`                                                        | a11y-validator                                                  | Owns fully transparent carets → `caret-contrast` skips them (no double report).                                                                                                     |

**Null hypothesis** (guide only): both checks need a cascade, colour maths and `@media` context — all already here. The marginal cost is small; the guide alone does not catch pasted CSS. Rules are worth it.

## Questions and Answers

**Q1. Why not in a11y-validator?** — It has no cascade, no `var()` resolution beyond DL#271's map, no contrast maths, no `@media` context (`flat-rules.ts:54`). Rebuilding them duplicates three mechanisms (DL#271 R5).

**Q2. Projects without `DESIGN.md` / without this plugin get no caret contrast?** — Yes, same as text contrast today. `caret-animation` needs only the plugin (like all reduced-motion rules).

**Q3. Background not found → assume white (like Plain A11y)?** — No. A build validator should stay silent when it cannot know; dark themes set on `html` outside the body would produce false positives.

**Q4. Flag fast blinking (> 3 flashes/s) separately?** — Not now. Only mention the limit in the message ("no more than 3 flashes per second"). Computing frequency from `animation-duration` and keyframe stops is possible later (own DL) if real pages show custom carets.

**Q5. `caret` shorthand inside keyframes?** — Counts as changing the caret colour if it has a colour token.

## Design

```mermaid
flowchart TD
  subgraph validateContrast
    A[resolveCascade] --> B{text-like field?}
    B -- yes --> C[caret = own or nearest ancestor caret-color]
    C --> D[bg = own or nearest ancestor background]
    D --> E{both parsed, caret custom, alpha > 0, bg opaque}
    E -- yes --> F{ratio < 3}
    F -- yes --> G[warning caret-contrast]
  end
  subgraph validateReducedMotion
    H[caretKeyframes: names whose frames set caret-color/caret] --> I[ungatedRules animation/animation-name naming them]
    I --> J[warning caret-animation]
  end
```

Messages:

- `Caret contrast ${ratio}:1 below 3:1 (WCAG 1.4.11) for caret-color "${caret}" on background "${bg}"` — suggestion: `Use a caret colour with at least 3:1 against the field background, or leave caret-color as auto.`
- `[reduced-motion/caret-animation] ${selector} animates the text caret (${name}) for everyone` — suggestion: `Wrap the animation in @media (prefers-reduced-motion: no-preference), keep it at 3 flashes per second or fewer, or leave the blink to the browser (caret-animation: auto). OS blink settings cannot be detected from CSS. Suppress with design-system: { allow-caret-animation: true }.` + `GUIDE`.

## Scope pre-mortem

| Gap                                                          | Decision                                           |
| ------------------------------------------------------------ | -------------------------------------------------- |
| Body `<style>` CSS in contrast                               | Not seen (host limit, `ctx.css` only). Documented. |
| Backgrounds from images/gradients, overlapping non-ancestors | Skip.                                              |
| `oklch`/`color()`/`color-mix` colours in contrast            | Skip (TL;DR 5).                                    |
| Blink frequency                                              | Message only (Q4).                                 |
| `caret-shape: block` contrast                                | Guide only (experimental).                         |
| OS caret settings                                            | Guide only (undetectable).                         |

## Implementation Plan

1. Tests first, red:
   - `test/validators/design-contrast.test.ts`: new `describe('DL#272 caret-contrast')` (inline HTML like the existing tests).
   - `test/validators/design-reduced-motion.test.ts` + fixtures `test/fixtures/reduced-motion/caret-*.css`.
   - Full `toEqual` on findings, no `toContain`.
2. `resolveColorValue` → RGBA; caret contrast pass in `validateContrast`.
3. `caretKeyframes` + `checkCaretAnimation` in `design-reduced-motion.ts`.
4. Guides, DL#147 rows, index → **[Implemented]**.
5. Scan repo `.jay-html`, `yarn confirm`, Implementation Results.

## Examples

```css
/* ❌ caret-contrast (on #ffffff background) */
input {
  caret-color: #d0d0d0;
  background: #ffffff;
}

/* ❌ caret-animation */
@keyframes caret-blink {
  50% {
    caret-color: transparent;
  }
}
.terminal input {
  caret-animation: manual;
  animation: caret-blink 0.2s infinite;
}

/* ✅ */
@media (prefers-reduced-motion: no-preference) {
  .terminal input {
    caret-animation: manual;
    animation: caret-blink 1s step-end infinite;
  }
}
input {
  caret-animation: manual;
} /* no blink — fine */
```

## Trade-offs

- Silence when unsure → misses some pages, but no theme false positives.
- Two hosts instead of one new validator → users see caret findings under two existing names; suppression keys stay per rule.

## Verification Criteria

- `caret-contrast`: fires on light caret / white bg; no fire on `auto`, `currentColor`, caret = text colour, transparent caret, unparseable colour, no background, semi-transparent background; inherits caret from a `.form` ancestor; background from an ancestor; semi-transparent caret blended; respects `require-contrast-aa` off and the allow mark.
- `caret-animation`: fires ungated; no fire inside `no-preference`, with a later `reduce` override, on bare `caret-animation: manual`, on keyframes without caret colour, on non-page files; suppression key works.
- Existing design-system tests unchanged; repo scan 0 findings; `yarn confirm` passes.

---

## Implementation Results

Implemented 2026-12-13 on `feat/a11y-caret-styling`, after DL#271. Drafted as #269, renumbered (see DL#271 Implementation Results).

**Code**

- `lib/validators/caret-contrast.ts` (new): `checkCaretContrast(cascade, findings)` and `parseColour(value)` (RGBA for `transparent`, hex 3/4/6/8, `rgb()`/`rgba()`/`hsl()`/`hsla()`, comma or space syntax). Called at the end of `validateContrast` with the same cascade.
- `lib/validators/design-reduced-motion.ts`: `SUPPRESS_KEYS.caretAnimation = 'allow-caret-animation'`, `Stylesheet.caretKeyframes` (`collectCaretKeyframes`), `checkCaretAnimation` on `ungatedRules`; runs last, after `transformKept`.

**Tests** — full `toEqual`, no `toContain`.

- `test/validators/design-contrast.test.ts`, `describe('DL#272 caret-contrast')`: red 11 failed / 18 passed → green 29/29.
- `test/validators/design-reduced-motion.test.ts`, `describe('DL#272 caret-animation')` + 7 fixtures `test/fixtures/reduced-motion/caret-animation-*.css`: red 3 failed / 57 passed → green 60/60.
- Package **368/368**, `tsc --noEmit` clean, Prettier clean. No existing test changed.

**Docs** — `agent-kit/designer/reduced-motion.md`: `## Caret blink (caret-animation)` + suppression-key row. `agent-kit/designer/design-system.md`: low caret contrast example and scope. DL#147: two rows in the design-system table. Index row.

**Repo check** — `caret` appears in none of the 764 tracked `.css` / `.scss` / `.jay-html` files → 0 new findings by construction.

### Deviations

1. **`resolveColorValue` was not extended** (TL;DR 5). Caret contrast uses its own `parseColour` in `caret-contrast.ts`, so text contrast keeps its exact behaviour (no new text findings from `hsl()` etc.). Text contrast can adopt `parseColour` later in its own change.
2. **New file `caret-contrast.ts`** instead of code inside `design-contrast.ts`; `design-contrast.ts` gains one import and one call.
3. **`caret-animation` messages follow the host's style** (quoted selector, "for every user") and add the host's second variant for an animation written **inside** the reduce block, as `scroll-timeline` does. Final texts are in the tests.
4. **Background lookup**: a fully transparent background layer is skipped and the search continues up; a translucent layer, a `background-image` or a `url(`/`gradient(` in `background` stops it with no finding.
5. **Caret equal to the text colour** is compared both as text and as parsed RGBA (`#d0d0d0` = `rgb(208,208,208)`).
6. **`isTextField` is duplicated** from a11y-validator (`caret-rules.ts`): the two plugins do not depend on each other. ⚠️ If a third copy appears, move it to a shared package.

### Repo-wide checks (2026-12-13)

- `yarn confirm`: rebuild passed; it stopped at `build:check-types` on a **pre-existing** error outside this change — `stack-server-runtime/test/error-view-state.test.ts(141,52)`: `Property 'entries' does not exist on type 'Headers'` (from the DL#265 commit on `main`).
- Remaining steps run separately: type check of every package (no stop on first error) → only that same error; `yarn test` → 4300 passed, 1 expected fail, 11 skipped, **5 failed, all in `@jay-framework/dev-server`**: `vite-factory.test.ts` (DL#266 deps cache) and 4 `dev-server.test.ts` timeouts. `vite-factory.test.ts` fails the same way with this change stashed (clean `main`), and `dev-server` does not depend on either validator. The 4 timeouts were not re-run in isolation (the run took over an hour, the machine likely slept).
- Prettier: all changed files clean. 10 generated files rewritten by the build (`.d.ts`, `expression-parser.cjs`) were reverted.
