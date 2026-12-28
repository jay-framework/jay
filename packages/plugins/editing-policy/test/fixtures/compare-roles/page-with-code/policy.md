---
version: 1
roles:
  designer:
    - selector: '**'
      rules: { design: yes, create: yes, code: no, delete: no }
  creator:
    - selector: '**'
      rules: { create: yes }
  remover:
    - selector: '**'
      rules: { delete: yes, code: no }
  developer:
    - selector: '**'
      rules: { create: yes, delete: yes, code: yes, design: yes }
---

`create` admits a page, not the code next to it.
