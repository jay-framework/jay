# 274 - LCP rule ignores lazy images

**Status: [Design]** — 2026-12-15. **[Implemented]** 2026-12-16 (see Implementation Results). Found in the AIditor retrospective of `req_mxp43z85_57c49c4f` (AIditor DL #82, Field report).

## Decisions for the Implementer (TL;DR)

1. **An image with `loading="lazy"` is not an LCP candidate.** It no longer sets `hasLargeImage`, so a page whose only large images are lazy gets no "No image has fetchpriority=\"high\"" warning.
2. **New warning: `fetchpriority="high"` together with `loading="lazy"` on the same `<img>`.** The two contradict each other: the browser defers the image it was told to fetch first.
3. **Existing fixtures that combine both attributes to silence other rules** are changed to `loading="eager" fetchpriority="high"` in the same change.
4. No change to the suppression key (`seo: { no-lcp-image: true }`) or to the component skip from DL#170.

## Background

`seo-validator` warns at page level when a large image exists and no image has `fetchpriority="high"`. DL#170 already narrowed it (components skipped, pages without static `<img>` skipped).

## Problem

An AIditor worker replaced a product grid with a below-the-fold scroll gallery: 8 images, all `loading="lazy"`, 600×600. `validate` warned that no image has `fetchpriority="high"`. The worker noted the gallery is below the fold, then added `fetchpriority="high"` to the first lazy image anyway, producing the contradiction from TL;DR 2. The galleries guide says the opposite: `fetchpriority="high"` "only for a hero's first slide" (aiditor `aiditor-galleries/skills/guide.md:16`).

The rule's only signals are size and the attribute:

- ✅ `seo-validator.ts:55-60`: `isLarge` = no explicit size, or width/height ≥ `LARGE_IMAGE_THRESHOLD` (200, `:45`). `loading` is not considered.
- ✅ `seo-validator.ts:62-64`: any `fetchpriority="high"` on the page satisfies the rule.
- ✅ `seo-validator.ts:270-288`: warning fires when `hasLargeImage && !hasFetchPriorityHigh`, unless `no-lcp-image` is suppressed.
- ✅ `seo-validator.ts:105-117`: `loading` is read later, only for the missing-`loading` rule.

`loading="lazy"` is the author saying "this is below the fold". Treating it as the LCP candidate contradicts the author's own markup.

## Prior Art / Adjacent Mechanisms

- **DL#170** (seo validator false positives): same rule, different false positives (components, no static images). Constrains: keep its skips. Not the same obstacle twice: #170 was about _which templates_ the rule applies to, this is about _which images_ count.
- **`no-lcp-image` suppression** (`:271`): works, but the warning text steers toward adding the attribute first. A suppression for a case the validator can detect itself is the wrong default.
- **Missing-`loading` rule** (`:105-117`) already asks authors to mark off-screen images lazy, so `loading="lazy"` is a reliable signal in validated templates.

## Questions and Answers

**Q1: What about a hero image wrongly marked lazy?** Then there is no fetchpriority warning, but TL;DR 2 doesn't fire either. A hero that is lazy is a separate (real) perf bug; detecting "above the fold" statically is not possible. Accepted gap.

**Q2: Should TL;DR 2 be an error?** No, a warning like the rest of the SEO rules.

## Design

In the `img` branch (`seo-validator.ts:54-64`):

```ts
const loading = el.getAttribute?.('loading');
const isLazy = loading === 'lazy';
if (isLarge && !isLazy) hasLargeImage = true;

const fetchPriorityHigh = el.getAttribute?.('fetchpriority') === 'high';
if (fetchPriorityHigh) hasFetchPriorityHigh = true;
if (fetchPriorityHigh && isLazy) {
  findings.push({
    severity: 'warning',
    message: `Image has both fetchpriority="high" and loading="lazy": ${imgTag}`,
    suggestion:
      'Use fetchpriority="high" only on the above-the-fold LCP image, with loading="eager". ' +
      'Below-the-fold images keep loading="lazy" and no fetchpriority.',
    element: imgTag,
    attribute: 'fetchpriority',
  });
}
```

The later missing-`loading` rule reuses `loading` instead of reading it again. Suppression key for TL;DR 2: `seo: { lazy-fetchpriority: true }`, following the existing `isSuppressed(ctx, key)` pattern (⚠️ assumed name: this file has only `no-lcp-image` ✅ `:271`; other validators use `allow-*` keys per DL#176, so pick one convention when implementing).

## Verification Criteria

1. Page with only lazy large images → no LCP warning.
2. Page with one eager large image and no `fetchpriority` → warning as today.
3. `<img loading="lazy" fetchpriority="high">` → the new warning; suppressible.
4. The AIditor case: the `/products` tunnel markup (8 lazy 600×600 images) validates without either warning.

## Scope pre-mortem

| Not handled                                                           | Decision                                       |
| --------------------------------------------------------------------- | ---------------------------------------------- |
| Lazy hero images (Q1)                                                 | Defer; no static fold signal                   |
| Images inside html-string bindings / `forEach` with dynamic `loading` | Unchanged from DL#170 (static attributes only) |
| CSS background images as LCP                                          | Out of scope                                   |

## Implementation Plan

1. Tests first (`test/validators/seo-validator.test.ts`): cases 1–3 above. Update the fixtures that use `loading="lazy" fetchpriority="high"` together (✅ at least `:50, :64, :72, :107, :159, :174, :182, :190`) to `loading="eager"`.
2. Change the `img` branch as in Design.
3. `packages/jay-stack/stack-cli/agent-kit-template/designer/validation-guide.md` (✅ LCP section at `:84`): one line: lazy images are never the LCP candidate; never combine `fetchpriority="high"` with `loading="lazy"`.

## Trade-offs

- Touching ~8 existing fixtures for TL;DR 3. Worth it: they currently model the contradiction as valid markup.

## Implementation Results

**Settled (open question in Design):** suppression key is `allow-lazy-fetchpriority`. ✅ `seo-validator.ts` already uses `allow-noindex`, `allow-css-import`, `allow-content-visibility-without-size` (`content-visibility.ts:8`), and every row of the DL#176 table is `allow-*`; `no-lcp-image` is the only exception.

**Code** (`packages/plugins/seo-validator/lib/validators/seo-validator.ts`, `img` branch):

- `loading` is read once at the top of the branch; `isLarge && !isLazy` sets `hasLargeImage`. The missing-`loading` rule reuses the same `loading`.
- New warning when `fetchpriority="high"` and `loading="lazy"` share an `<img>`, unless `seo: { allow-lazy-fetchpriority: true }`.

**Tests** (`test/validators/seo-validator.test.ts`), new `describe('lazy images and LCP (DL#274)')`: only-lazy large image → no LCP warning; lazy image without dimensions → none; eager large image without fetchpriority → LCP warning; lazy + high → the new warning (full `toEqual`); the same suppressed → none; Verification 4, the AIditor gallery (8 lazy 600×600 images) → no findings. 4 of the 6 failed before the code change (the eager and suppressed cases pass either way).

Existing test inputs changed:

- 9 inputs that paired `lazy` + `high` to silence other rules → `loading="eager"` (`:50, :64, :72, :107, :159, :174, :182, :190, :247`).
- `:214` ("passes img with loading=\"lazy\"") → dropped `fetchpriority` instead, so it still tests a lazy image.
- 3 inputs that expected the LCP warning on a _lazy_ large image → `loading="eager"` (`:232`, and the DL#170 block's "warns when page has large image without fetchpriority" / "warns when image has no dimensions").

**Docs:** `agent-kit-template/designer/validation-guide.md` LCP section: one paragraph (lazy images are never the LCP candidate; never combine with `fetchpriority="high"`; the suppression key). DL#147 and DL#176 got an addendum each instead of an in-place table edit. `examples/jay-stack/design-system-demo/agent-kit/designer/validation-guide.md` left as is: already ~144 lines behind the template.

**Test results:** seo-validator 113/113 ✅; design-system-validator 437/437 ✅; stack-cli `agent-kit-dev-only-pages` 4/4 ✅; `tsc --noEmit` clean.

### Deviations

1. The suggestion also names the suppression key and the guide: every suppressible warning must, per DL#176 Phase 4. The Design snippet left this out.
2. Besides the fixtures from Implementation Plan 1, three more test inputs had to change (see the list above).

### Claims falsified

- Implementation Plan 1 / Trade-offs: "~8 fixtures" use the pair. Wrong: there were 10 (`:214`, `:247` not listed), plus 3 lazy-image inputs that asserted the old LCP behavior. Plan 1 said "at least", so the list was incomplete rather than wrong.
