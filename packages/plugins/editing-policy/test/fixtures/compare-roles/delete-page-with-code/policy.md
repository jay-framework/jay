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

Deleting a page with a `page.ts` also needs `code`.
