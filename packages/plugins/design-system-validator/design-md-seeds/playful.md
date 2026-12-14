---
name: Playful
colors:
  bg: '#fffaf2'
  surface: '#ffffff'
  border: '#f0e3d0'
  text: '#2b2140'
  text-muted: '#6b5f80'
  primary: '#6c3cf0'
  primary-contrast: '#ffffff'
  sunny: '#ffc93c'
  coral: '#ff6b6b'
  mint: '#2ec4a6'
typography:
  display:
    fontFamily: Nunito
    fontSize: 52px
    fontWeight: 800
    lineHeight: 1.1
  heading:
    fontFamily: Nunito
    fontSize: 28px
    fontWeight: 800
    lineHeight: 1.25
  body:
    fontFamily: Nunito
    fontSize: 17px
    fontWeight: 500
    lineHeight: 1.6
  caption:
    fontFamily: Nunito
    fontSize: 13px
    fontWeight: 700
    lineHeight: 1.4
spacing:
  xs: 6px
  sm: 12px
  md: 20px
  lg: 32px
  xl: 56px
rounded:
  sm: 10px
  md: 18px
  pill: 999px
breakpoints:
  mobile: 640px
  tablet: 1024px
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.primary-contrast}'
    rounded: '{rounded.pill}'
    padding: 14px 26px
  card:
    backgroundColor: '{colors.surface}'
    borderColor: '{colors.border}'
    rounded: '{rounded.md}'
    padding: '{spacing.lg}'
---

# Playful

Friendly and bright: a violet primary, three cheerful accents, very round shapes and one rounded sans-serif.

- `primary` is for actions; `sunny`, `coral` and `mint` are for illustrations, tags and highlights — not for text on white.
- Use `pill` for buttons and chips, `md` for cards.
- Keep copy short and warm; headings are heavy (800).
