# Changelog

## Unreleased

- **Reduced-motion final review (DL#252).** `not all and (prefers-reduced-motion: no-preference)` is
  read as reduce. Smooth scroll, scroll-driven animation and movement transitions longer than 1ms
  written inside a reduce block now warn. `reduced-motion-js` detects quoted `'behavior'` keys.
- **Reduced-motion validation (DL#252).** New page validator `design-reduced-motion` with six
  **warnings**: `reduced-motion/missing`, `blanket-reset`, `smooth-scroll`, `scroll-timeline`,
  `view-transition` and `transform-kept`. Pages only; reads linked, head and body `<style>` CSS. New
  project validator `reduced-motion-js` (warning) flags `scroll*({ behavior: 'smooth' })` and
  `element.animate()` in `src` code (comments and strings are ignored) of files with no
  `matchMedia(...prefers-reduced-motion...)` call. A reduce override counts only when it comes after the
  rule it overrides; `html` and `:root` are treated as the same selector; CSS nesting is unwrapped
  before checking; a scroll-driven fade (opacity keyframes) does not warn. Suppress the CSS rules
  per page under `design-system:` (`allow-no-reduced-motion`, `allow-blanket-motion-reset`,
  `allow-smooth-scroll`, `allow-scroll-animation`, `allow-view-transition`,
  `allow-transform-under-reduce`). New guide: `agent-kit/designer/reduced-motion.md`.
- The old reduced-motion check in `design-tokens` is removed; it no longer warns on opacity/colour
  fades, and the guide no longer recommends the blanket `*` duration reset.
