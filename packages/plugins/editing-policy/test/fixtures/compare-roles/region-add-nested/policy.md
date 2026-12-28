---
version: 1
roles:
  composer:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly }
  writer:
    - selector: '**'
      rules: { content: yes, design: no }
  designer:
    - selector: '**'
      rules: { design: yes }
---

Nested regions are compared with their own templates.
