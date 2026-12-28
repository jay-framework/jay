---
version: 1
roles:
  composer:
    - selector: '**'
      rules: { design: designSystemOnly }
    - selector: 'src/pages/page.jay-html#hero'
      rules: { design: yes }
  designer:
    - selector: '**'
      rules: { design: yes }
---

A region that is gone brings no import, also if it was removed where `design` allows it.
