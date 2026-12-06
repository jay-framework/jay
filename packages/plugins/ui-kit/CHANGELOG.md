# Changelog

## Unreleased

- **Reduced motion (DL#252).** The scroll carousel's prev/next buttons scroll with
  `behavior: 'instant'` under `prefers-reduced-motion: reduce` (new export `scrollCarouselBy`). The
  `scroll-carousel.md` guide gates `scroll-behavior: smooth` inside
  `@media (prefers-reduced-motion: no-preference)`.
