---
version: 1
roles:
  developer:
    - selector: '**'
      rules: { design: yes }
    - selector: 'src/pages/page.jay-html#hero'
      rules: { create: yes, delete: no }
---

# `create` and `delete` are about pages
