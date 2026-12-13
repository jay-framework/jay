---
name: Bold
colors:
  bg: '#ffffff'
  surface: '#fff4d6'
  text: '#111111'
  text-muted: '#4a4a4a'
  primary: '#ff3d00'
  primary-contrast: '#ffffff'
  secondary: '#1b1bff'
  ink: '#111111'
typography:
  display:
    fontFamily: Space Grotesk
    fontSize: 64px
    fontWeight: 700
    lineHeight: 1
  heading:
    fontFamily: Space Grotesk
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.15
  body:
    fontFamily: Space Grotesk
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.55
spacing:
  xs: 4px
  sm: 12px
  md: 20px
  lg: 40px
  xl: 80px
rounded:
  none: 0px
  sm: 2px
breakpoints:
  mobile: 640px
  tablet: 1024px
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.primary-contrast}'
    rounded: '{rounded.none}'
    padding: 14px 28px
    borderColor: '{colors.ink}'
  card:
    backgroundColor: '{colors.surface}'
    borderColor: '{colors.ink}'
    rounded: '{rounded.none}'
    padding: '{spacing.lg}'
---

# Bold

Loud and graphic: big type, hard edges, two saturated colors and thick ink borders.

- Square corners everywhere (`rounded.none`).
- One `primary` element per screen; `secondary` for links and highlights.
- Large type scale: pair `display` headlines with lots of whitespace.
