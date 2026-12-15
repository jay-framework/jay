---
name: Warm
colors:
  bg: '#faf7f2'
  surface: '#f1ebe1'
  border: '#e2d8c8'
  text: '#2b2420'
  text-muted: '#6e625a'
  primary: '#b4532a'
  primary-contrast: '#ffffff'
  accent: '#3f6b4f'
typography:
  display:
    fontFamily: Fraunces
    fontSize: 52px
    fontWeight: 600
    lineHeight: 1.05
  heading:
    fontFamily: Fraunces
    fontSize: 30px
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: Source Sans 3
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.65
  caption:
    fontFamily: Source Sans 3
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.4
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 32px
  xl: 64px
rounded:
  sm: 6px
  md: 14px
  pill: 999px
breakpoints:
  mobile: 640px
  tablet: 1024px
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.primary-contrast}'
    rounded: '{rounded.pill}'
    padding: 12px 24px
  card:
    backgroundColor: '{colors.surface}'
    rounded: '{rounded.md}'
    padding: '{spacing.lg}'
---

# Warm

An editorial, crafted feel: warm neutrals, a terracotta accent and a serif display face.

- Never use pure black or pure white; use `text` on `bg`.
- Headlines use the serif (`display`, `heading`); everything else uses the sans.
- Generous whitespace: `lg` between blocks, `xl` between sections.
