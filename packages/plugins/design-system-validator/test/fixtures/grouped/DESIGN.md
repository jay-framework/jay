---
name: Grouped
description: Grouped tokens with references.
colors:
  surface:
    base: '#f9f5f2'
    raised: '#ffffff'
  brand:
    primary: '#e2552d'
    hover: '{colors.brand.primary}'
  text: '#1b1a19'
  link: '{colors.brand.hover}'
  loop-a: '{colors.loop-b}'
  loop-b: '{colors.loop-a}'
  missing: '{colors.nope}'
  whole-group: '{colors.surface}'
typography:
  heading:
    h1:
      fontFamily: Fraunces
      fontSize: 40px
      fontWeight: 600
  body:
    fontFamily: Inter
    fontSize: '{spacing.md}'
spacing:
  md: 16px
  scale:
    lg: 24px
rounded:
  card: '{rounded.base}'
  base: 12px
motion:
  quick:
    duration: 100ms
    delay: 20ms
    timingFunction: 'cubic-bezier(0.2, 0, 0, 1)'
components:
  button:
    backgroundColor: '{colors.brand.primary}'
    typography: '{typography.body}'
---

# Grouped
