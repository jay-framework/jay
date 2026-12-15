---
name: Neutral
colors:
  bg: '#ffffff'
  surface: '#f6f7f9'
  border: '#e3e6ea'
  text: '#1a1d21'
  text-muted: '#5f6773'
  primary: '#2f5bea'
  primary-contrast: '#ffffff'
  danger: '#c62828'
typography:
  display:
    fontFamily: Inter
    fontSize: 48px
    fontWeight: 700
    lineHeight: 1.1
  heading:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.25
  body:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.6
  caption:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.4
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 48px
rounded:
  sm: 4px
  md: 8px
  pill: 999px
breakpoints:
  mobile: 640px
  tablet: 1024px
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.primary-contrast}'
    rounded: '{rounded.md}'
    padding: 12px 20px
  card:
    backgroundColor: '{colors.surface}'
    borderColor: '{colors.border}'
    rounded: '{rounded.md}'
    padding: '{spacing.lg}'
---

# Neutral

A quiet, general-purpose system: white surfaces, one blue accent, and a single sans-serif family.

- Use `primary` only for the main action on a screen.
- Body text is `text`; secondary text is `text-muted`. Never place `text-muted` on `surface` below 14px.
- Keep layouts on the spacing scale; prefer `md` and `lg` between blocks.
