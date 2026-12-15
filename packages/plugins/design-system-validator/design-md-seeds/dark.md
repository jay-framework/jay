---
name: Dark
colors:
  bg: '#0e1116'
  surface: '#161b22'
  border: '#2a313c'
  text: '#e6edf3'
  text-muted: '#9aa4b2'
  primary: '#4f8cff'
  primary-contrast: '#0e1116'
  success: '#3fb950'
typography:
  display:
    fontFamily: Inter
    fontSize: 44px
    fontWeight: 700
    lineHeight: 1.1
  heading:
    fontFamily: Inter
    fontSize: 26px
    fontWeight: 600
    lineHeight: 1.25
  body:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.6
  code:
    fontFamily: JetBrains Mono
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 40px
rounded:
  sm: 4px
  md: 10px
breakpoints:
  mobile: 640px
  tablet: 1024px
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.primary-contrast}'
    rounded: '{rounded.sm}'
    padding: 10px 18px
  card:
    backgroundColor: '{colors.surface}'
    borderColor: '{colors.border}'
    rounded: '{rounded.md}'
    padding: '{spacing.lg}'
---

# Dark

A dark-first product UI. Elevation comes from lighter surfaces, not shadows.

- Declare `color-scheme: dark` (meta and CSS) so native controls match.
- Use `surface` for raised areas and `border` for separation.
- Keep `primary` for interactive elements only.
