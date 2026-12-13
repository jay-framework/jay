---
name: Shapes
colors:
  base: '#336699'
  # alias and nested map: not plain values
  primary: &brand '#112233'
  primary-alias: *brand
  brand:
    500: '#ff0000'
    600: '#cc0000'

typography:
  body:
    fontFamily: Inter, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif
    fontSize: 16px
  inline: { fontFamily: Inter, fontSize: 16px }
  ref: '{typography.body}'

spacing:
  md: 16px
---

# Shapes

Edge cases for the settings editor.
