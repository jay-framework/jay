---
version: 1
roles:
  all:
    - selector: '**'
      rules: { code: yes }
  guarded:
    - selector: '**'
      rules: { code: yes }
    - selector: 'src/a/**'
      rules: { code: no }
  none:
    - selector: '**'
      rules: { create: yes, delete: yes }
---

A moved code file needs `code` on both paths.
