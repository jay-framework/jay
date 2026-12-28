---
version: 1
roles:
  creator:
    - selector: '**'
      rules: { create: yes }
  remover:
    - selector: '**'
      rules: { delete: yes }
---

The two sides of a move may be allowed by different roles.
