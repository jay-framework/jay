---
version: 1
roles:
  editor:
    - selector: '**'
      rules: { create: yes, delete: yes, design: yes }
    - selector: '**/*.jay-html#legal'
      rules: { edit: no }
---

A component has no `delete` permission, so a locked part protects its file.
