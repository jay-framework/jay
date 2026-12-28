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

Moving a paragraph into a new `<div>` is both.
