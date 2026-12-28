---
version: 1
roles:
  composer:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly }
  designer:
    - selector: '**'
      rules: { design: yes }
---

The order in a list does.
