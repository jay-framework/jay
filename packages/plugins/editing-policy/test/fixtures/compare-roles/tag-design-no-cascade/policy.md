---
version: 1
roles:
  near:
    - selector: '**'
      rules: { content: yes, design: no }
    - selector: 'src/pages/page.jay-html#a'
      rules: { content: yes }
  far:
    - selector: '**'
      rules: { content: yes }
    - selector: 'src/pages/page.jay-html#a'
      rules: { design: no }
---

`design: no` counts as `content: no` in the cascade, so the nearest selector wins.
