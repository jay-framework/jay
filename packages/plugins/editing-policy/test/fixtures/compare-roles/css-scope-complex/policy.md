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

So is a scope that is more than a list of classes.
