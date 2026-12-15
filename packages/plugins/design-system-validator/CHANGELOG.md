# Changelog

## Unreleased

- **Layout shift and flicker (DL#247).** Three new **warnings**: `design-media-dimensions` flags a
  `<video>`/`<iframe>` with no width/height or `aspect-ratio` (attributes, inline style or CSS);
  `design-hidden-root` flags anti-flicker `opacity: 0` / `visibility: hidden` on `html`, `body` or the
  page root (pages only; a CSS `animation` beside it gets a fade-in message instead); `design-view-transition-expect` flags `@view-transition { navigation: auto }`
  without `<link rel="expect" blocking="render">` (pages only). CSS nesting is unwrapped before
  checking, and CSS that does not parse never fails validation. Suppress per page under
  `design-system:` (`allow-media-no-dimensions`, `allow-hidden-root`,
  `allow-view-transition-no-expect`). New guide: `agent-kit/designer/layout-stability.md`.

- **Dark mode and theme-adaptive controls (DL#246).** New page validator `color-scheme` with five
  **warnings**: `no-color-scheme-meta`, `color-scheme-meta-light-only`,
  `dark-toggle-without-color-scheme`, `light-dark-without-color-scheme` and `fixed-control-colors`.
  It runs only on pages with a dark theme (`prefers-color-scheme: dark`, a `.dark` /
  `[data-theme="dark"]` toggle, `light-dark()` or `color-scheme: dark`); component files are skipped.
  CSS nesting is unwrapped before checking, and CSS that does not parse gives no findings. Suppress per
  page under `design-system:` (`allow-*` per rule) or per line with `/* design-system: allow */`. New
  guide: `agent-kit/designer/dark-mode-patterns.md`. New dependency: `postcss-value-parser`.

## 0.26.8 (2026-12-06)

- **Reduced-motion validation (DL#252).** New page validator `design-reduced-motion` with six
  **warnings**: `reduced-motion/missing`, `blanket-reset`, `smooth-scroll`, `scroll-timeline`,
  `view-transition` and `transform-kept`. Pages only; reads linked, head and body `<style>` CSS. New
  project validator `reduced-motion-js` (warning) flags `scroll*({ behavior: 'smooth' })` and
  `element.animate()` in `src` code (comments and strings are ignored) of files with no
  `matchMedia(...prefers-reduced-motion...)` call. A reduce override counts only when it comes after the
  rule it overrides; `html` and `:root` are treated as the same selector; CSS nesting is unwrapped
  before checking; a scroll-driven fade (opacity keyframes) does not warn; smooth scroll, scroll-driven animation
  and movement transitions longer than 1ms written inside a reduce block warn too;
  `not all and (prefers-reduced-motion: no-preference)` counts as reduce; quoted `'behavior'` keys are
  detected. Suppress the CSS rules
  per page under `design-system:` (`allow-no-reduced-motion`, `allow-blanket-motion-reset`,
  `allow-smooth-scroll`, `allow-scroll-animation`, `allow-view-transition`,
  `allow-transform-under-reduce`). New guide: `agent-kit/designer/reduced-motion.md`.
- The old reduced-motion check in `design-tokens` is removed; it no longer warns on opacity/colour
  fades, and the guide no longer recommends the blanket `*` duration reset.
