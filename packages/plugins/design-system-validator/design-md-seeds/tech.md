---
name: Tech
colors:
  surface:
    base: '#f8fafc'
    raised: '#ffffff'
    sunken: '#eef2f7'
  text:
    primary: '#0f172a'
    secondary: '#475569'
  brand:
    primary: '#4f46e5'
    hover: '#4338ca'
    contrast: '#ffffff'
  status:
    success: '#059669'
    warning: '#d97706'
    danger: '#dc2626'
  border: '#e2e8f0'
typography:
  display:
    fontFamily: Inter
    fontSize: 48px
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: -0.02em
  heading:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.6
  code:
    fontFamily: JetBrains Mono
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 40px
rounded:
  sm: 6px
  md: 10px
  pill: 999px
breakpoints:
  mobile: 640px
  tablet: 1024px
  desktop: 1280px
motion:
  quick:
    duration: 120ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
components:
  button-primary:
    backgroundColor: '{colors.brand.primary}'
    textColor: '{colors.brand.contrast}'
    rounded: '{rounded.md}'
    padding: 10px 18px
  card:
    backgroundColor: '{colors.surface.raised}'
    borderColor: '{colors.border}'
    rounded: '{rounded.md}'
    padding: '{spacing.lg}'
---

# Tech

A SaaS / developer-product system: slate neutrals, an indigo brand, status colors, dense type and a monospace for code. Colors are grouped (spec YAML groups): `surface`, `text`, `brand`, `status`.

- `brand.primary` for primary actions; `brand.hover` on hover. Status colors only for state, never decoration.
- Use `code` for keys, IDs and snippets.
- Interactions are fast (`motion.quick`); avoid decorative animation.
