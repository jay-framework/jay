---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, design: yes, css: yes }
    - selector: 'page.jay-html#note'
      rules: { design: no }
  ds:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly }
---

The marked tag itself belongs to its part.
