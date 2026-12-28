---
version: 1
roles:
  editor:
    - selector: '**'
      rules: { create: yes, delete: yes, design: yes }
    - selector: '**/*.jay-html#legal'
      rules: { edit: no }
---

The same when the component is moved.
