---
name: Editorial
colors:
  paper: '#fbf8f3'
  surface: '#f3eee6'
  rule: '#ddd5c8'
  ink: '#1b1a17'
  ink-muted: '#5d5850'
  accent: '#a3271f'
  accent-contrast: '#ffffff'
typography:
  display:
    fontFamily: Fraunces
    fontSize: 56px
    fontWeight: 600
    lineHeight: 1.05
  heading:
    fontFamily: Fraunces
    fontSize: 30px
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: Source Serif 4
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.7
  caption:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: 0.06em
spacing:
  xs: 4px
  sm: 8px
  md: 20px
  lg: 32px
  xl: 64px
rounded:
  none: 0px
  sm: 2px
breakpoints:
  mobile: 640px
  tablet: 1024px
components:
  button-primary:
    backgroundColor: '{colors.ink}'
    textColor: '{colors.paper}'
    rounded: '{rounded.none}'
    padding: 12px 24px
  card:
    backgroundColor: '{colors.paper}'
    borderColor: '{colors.rule}'
    rounded: '{rounded.none}'
    padding: '{spacing.lg}'
---

# Editorial

A magazine-like system: warm paper, near-black ink, serif headlines and generous line length for reading.

- Headlines are `display` / `heading` (serif); long text is `body`. Captions and labels use `caption` in uppercase.
- `accent` marks links and one highlight per page — never large color blocks.
- Square corners everywhere; separate sections with `rule` lines rather than shadows.
