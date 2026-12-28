---
version: 1
roles:
  opened:
    - selector: '**'
      rules: { content: no }
    - selector: 'src/pages/page.jay-html#hero'
      rules: { design: yes }
  closed:
    - selector: '**'
      rules: { design: yes }
    - selector: 'src/pages/page.jay-html#hero'
      rules: { content: no }
  nodesign:
    - selector: '**'
      rules: { design: yes }
    - selector: 'src/pages/page.jay-html#hero'
      rules: { design: no }
  locked:
    - selector: '**'
      rules: { design: yes }
    - selector: 'src/pages/page.jay-html#hero'
      rules: { edit: no }
  system:
    - selector: '**'
      rules: { content: no }
    - selector: 'src/pages/page.jay-html#hero'
      rules: { design: designSystemOnly }
---

`design: yes` counts as `content: yes` at its own place in the cascade; `design: no` does not close text.
