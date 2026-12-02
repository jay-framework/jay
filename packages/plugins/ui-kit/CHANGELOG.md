# Changelog

## Unreleased

- `scrollCarouselBy` no longer throws where `matchMedia` is undefined (jsdom, some webviews); it
  falls back to `behavior: 'smooth'` (DL#243).
- **Reduced motion (DL#243).** The scroll carousel's prev/next buttons scroll with
  `behavior: 'instant'` under `prefers-reduced-motion: reduce` (new export `scrollCarouselBy`). The
  `scroll-carousel.md` guide gates `scroll-behavior: smooth` inside
  `@media (prefers-reduced-motion: no-preference)`.
