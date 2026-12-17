# Reduced motion

Some people get dizzy or sick from motion on screen (vestibular disorders). They turn on
"reduce motion" in their OS, and the page sees `prefers-reduced-motion: reduce`.

Reduced motion does **not** mean "no animation". It means **no movement**:

| Kind     | Examples                                                                                                           | Under reduce                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Movement | `transform`/`translate`/`scale`/`rotate`, smooth scroll, parallax, zoom, scroll-driven animation, view transitions | Remove it, or replace it with a fade                        |
| Fades    | `opacity`, `color`, `background`, `box-shadow`                                                                     | **Keep** — they show state changes and do not move anything |

The `design-reduced-motion` validator checks page CSS (pages only, no `DESIGN.md` needed). The
`reduced-motion-js` project validator checks `src/**` scripts.

## Two patterns

**1. Opt in (default).** Write the calm version first; add movement only for users who did not ask for less.

```css
.card {
  transition: opacity 200ms ease;
}
@media (prefers-reduced-motion: no-preference) {
  .card {
    transition:
      opacity 200ms ease,
      transform 300ms ease;
  }
  .card:hover {
    transform: translateY(-4px);
  }
}
```

**2. Override per selector.** Keep the moving rule, and turn off the movement for that selector under `reduce`.

```css
.lift {
  transition: transform 200ms;
}
.lift:hover {
  transform: translateY(-4px);
}
@media (prefers-reduced-motion: reduce) {
  .lift {
    transition: none;
  }
  .lift:hover {
    transform: none;
  }
}
```

ui-kit examples: `spring-button-hover.md`, `sticky-header-scroll.md`.

A fade alone needs no gate and gets no warning:

```css
.dropdown {
  opacity: 0;
  transition: opacity 0.15s;
}
```

## ❌ The `*` reset

```css
/* ❌ reduced-motion/blanket-reset */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
  }
}
```

It also kills the fades that tell users something changed, and JS waiting for `transitionend` or
`animationend` may never run. Reduce motion per element instead.

## Smooth scroll

```css
html {
  scroll-behavior: smooth;
} /* ❌ */
@media (prefers-reduced-motion: no-preference) {
  html {
    scroll-behavior: smooth;
  }
} /* ✅ */
```

Setting `scroll-behavior: smooth` inside `reduce` is not a fix; `scroll-behavior: auto` for the same selector is.

## Scroll-driven animation

```css
/* ❌ reduced-motion/scroll-timeline */
.bar {
  animation: grow linear;
  animation-timeline: scroll();
}

/* ✅ */
@media (prefers-reduced-motion: no-preference) {
  .bar {
    animation: grow linear;
    animation-timeline: scroll();
  }
}
/* or: @media (prefers-reduced-motion: reduce) { .bar { animation: none; } } */
```

## View transitions

```css
@view-transition {
  navigation: auto;
} /* ❌ */
@media (prefers-reduced-motion: no-preference) {
  @view-transition {
    navigation: auto;
  } /* ✅ */
}
```

## Carousels and hover transforms (`transform-kept`)

Removing the transition is not enough: the transform still applies, so the item **jumps**. Reset
`transform: none` on the **selector that sets the transform**, after it in the CSS:

```css
.slide {
  transition: transform 300ms;
}
.slide:hover {
  transform: scale(1.1);
}
@media (prefers-reduced-motion: reduce) {
  .slide {
    transition: none;
  }
  .slide:hover {
    transform: none;
  } /* ✅ .slide { transform: none } would lose to .slide:hover */
}
```

Or keep `.slide:hover { transform }` inside `no-preference`.

## Caret blink (`caret-animation`)

Colour and opacity fades never trigger these rules — with one exception: a custom **caret blink**. A
caret is often the only focus indicator in a text field, a fast blink can be a flashing hazard
(WCAG 2.3.1), and an author blink overrides the "stop blinking" setting people choose in their OS,
which CSS cannot read.

`reduced-motion/caret-animation` reports an `animation` / `animation-name` that runs `@keyframes`
changing `caret-color` (or a `caret` shorthand with a colour) and is not gated. `caret-animation: manual`
on its own (no blink at all) is fine and never reported.

```css
@keyframes caret-blink {
  50% {
    caret-color: transparent;
  }
}

/* ❌ runs for everyone */
.terminal input {
  caret-animation: manual;
  animation: caret-blink 1s step-end infinite;
}

/* ✅ opt-in, 1 blink per second */
@media (prefers-reduced-motion: no-preference) {
  .terminal input {
    caret-animation: manual;
    animation: caret-blink 1s step-end infinite;
  }
}
```

Better still: leave blinking to the browser (`caret-animation: auto`). Keep any custom blink at
3 flashes per second or fewer — the check does not measure the rate.

## JS motion

`scrollTo`/`scrollBy`/`scrollIntoView({ behavior: 'smooth' })` and `element.animate()` ignore CSS
media queries. Check the preference yourself, inside `exec$`:

```ts
refs.track.exec$((el) => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollBy({ left: el.clientWidth, behavior: reduce ? 'instant' : 'smooth' });
});
```

Use `'instant'`, never `'auto'`: `'auto'` defers to CSS `scroll-behavior`, which may still be `smooth`.
Skip `element.animate()` (or use a fade) when `reduce` is true.

`reduced-motion/js-motion` reports a file that uses `behavior: 'smooth'` or `.animate(` in code and
has no `matchMedia(...prefers-reduced-motion...)` call. Comments and strings are ignored: a comment
that mentions `prefers-reduced-motion` is not a check. Write the query inline, as in `matchMedia('(prefers-reduced-motion: reduce)')`: a query held in a variable (`matchMedia(q)`) is not recognised as a check. It has **no** suppression key: checking the
preference in that file is both the fix and the way to silence it.

## Known limits

- Selectors are compared as written. `html` and `:root` count as the same; other equivalent forms do
  not (`.a:hover` vs `.a:is(:hover)`, reordered compounds). Write the reduce override with the same
  selector as the rule it overrides.
- A reduce override only counts when it comes **after** the rule it overrides in the page CSS.
- `reduced-motion/missing` is page-wide: any `prefers-reduced-motion` block on the page, even one that
  covers a different element, silences it. The targeted rules still check each selector.
- Inside a reduce block, a transition of 1ms or less (`0.01ms`, `0.001s`) is a reset, not motion.
- CSS nesting is unwrapped before checking: `&.open` is reported as `.list.open`, and a
  `@media (prefers-reduced-motion: reduce)` block nested inside a rule overrides that rule.
- When the check cannot tell, it counts motion: `transition: all`, and an animation whose
  `@keyframes` are not in the page CSS (e.g. from a plugin theme), are treated as movement.
- Only `transform`, `translate`, `scale` and `rotate` count as movement. Moving an element by
  animating `left`, `top` or `margin` is not detected, so animate `transform` instead; it is also
  smoother.

## Suppression keys

In `<script type="application/jay-validations">` under `design-system:`:

| Key                            | Rule                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------- |
| `allow-no-reduced-motion`      | `reduced-motion/missing` — the page moves elements and has no `prefers-reduced-motion` block at all |
| `allow-blanket-motion-reset`   | `reduced-motion/blanket-reset`                                                                      |
| `allow-smooth-scroll`          | `reduced-motion/smooth-scroll`                                                                      |
| `allow-scroll-animation`       | `reduced-motion/scroll-timeline`                                                                    |
| `allow-view-transition`        | `reduced-motion/view-transition`                                                                    |
| `allow-transform-under-reduce` | `reduced-motion/transform-kept`                                                                     |
| `allow-caret-animation`        | `reduced-motion/caret-animation`                                                                    |
