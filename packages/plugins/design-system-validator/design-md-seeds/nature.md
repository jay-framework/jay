---
name: Nature
colors:
  bg: '#f6f4ee'
  surface: '#ecebe2'
  border: '#d6d4c6'
  text: '#1f2a22'
  text-muted: '#56635a'
  primary: '#2f6b4f'
  primary-contrast: '#ffffff'
  earth: '#8a5a3b'
  sky: '#7fa6b8'
typography:
  display:
    fontFamily: DM Serif Display
    fontSize: 50px
    fontWeight: 400
    lineHeight: 1.1
  heading:
    fontFamily: DM Serif Display
    fontSize: 28px
    fontWeight: 400
    lineHeight: 1.25
  body:
    fontFamily: DM Sans
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.65
  caption:
    fontFamily: DM Sans
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.4
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 28px
  xl: 56px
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
    padding: 12px 22px
  card:
    backgroundColor: '{colors.surface}'
    borderColor: '{colors.border}'
    rounded: '{rounded.md}'
    padding: '{spacing.lg}'
---

# Nature

Calm and organic: stone backgrounds, a forest-green primary, earth and sky accents, serif display with a clean sans body.

- `primary` for actions and key links; `earth` and `sky` for imagery frames, tags and illustrations.
- Prefer photography with natural light; keep UI chrome quiet and soft-cornered.
- Generous spacing between sections (`lg` / `xl`).
