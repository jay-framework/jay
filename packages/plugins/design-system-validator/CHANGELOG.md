# Changelog

## Unreleased

- **Reduced-motion validation (DL#243).** New page validator `design-reduced-motion` with six
  **warnings**: `reduced-motion/missing`, `blanket-reset`, `smooth-scroll`, `scroll-timeline`,
  `view-transition` and `transform-kept`. Pages only; reads linked, head and body `<style>` CSS. New
  project validator `reduced-motion-js` (warning) flags `scroll*({ behavior: 'smooth' })` and
  `element.animate()` in `src` files that never check `prefers-reduced-motion`. Suppress the CSS rules
  per page under `design-system:` (`allow-no-reduced-motion`, `allow-blanket-motion-reset`,
  `allow-smooth-scroll`, `allow-scroll-animation`, `allow-view-transition`,
  `allow-transform-under-reduce`). New guide: `agent-kit/designer/reduced-motion.md`.
- The old reduced-motion check in `design-tokens` is removed; it no longer warns on opacity/colour
  fades, and the guide no longer recommends the blanket `*` duration reset.
