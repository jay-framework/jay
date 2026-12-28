---
version: 1
roles:
  hero:
    - selector: 'src/pages/page.jay-html#hero'
      rules: { design: yes }
  page:
    - selector: '**'
      rules: { design: yes }
    - selector: 'src/pages/page.jay-html#price'
      rules: { edit: no }
  system:
    - selector: '**'
      rules: { design: designSystemOnly }
---

The order of rules decides which one wins.
