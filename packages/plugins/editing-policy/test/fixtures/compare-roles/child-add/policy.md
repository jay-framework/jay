---
version: 1
roles:
  hero:
    - selector: 'src/pages/page.jay-html#hero'
      rules: { design: yes }
    - selector: 'src/pages/page.jay-html#price'
      rules: { edit: no }
    - selector: 'src/pages/page.jay-html#note'
      rules: { content: no }
    - selector: 'src/pages/page.jay-html#reviewed'
      rules: { publish: review }
  page:
    - selector: '**'
      rules: { design: yes }
  system:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly }
  client:
    - selector: '**'
      rules: { content: yes }
    - selector: 'src/pages/page.jay-html#text'
      rules: { content: yes }
---

`design` on a section is enough to add a marked child, here one that others may edit.
