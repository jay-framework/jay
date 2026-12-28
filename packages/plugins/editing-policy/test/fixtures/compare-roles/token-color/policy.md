---
version: 1
roles:
  writer:
    - selector: '**'
      rules: { content: yes }
  textonly:
    - selector: '**'
      rules: { content: yes, design: no }
  designer:
    - selector: '**'
      rules: { design: yes }
  stylist:
    - selector: '**'
      rules: { design: yes, content: no }
---

A text color from the design tokens is content.
