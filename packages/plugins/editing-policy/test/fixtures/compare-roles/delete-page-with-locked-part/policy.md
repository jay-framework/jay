---
version: 1
roles:
  editor:
    - selector: '**'
      rules: { create: yes, delete: yes, design: yes }
    - selector: '**/*.jay-html#legal'
      rules: { edit: no }
---

`delete` is enough for a page, also with a locked part in it.
