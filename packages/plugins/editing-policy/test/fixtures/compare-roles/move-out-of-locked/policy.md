---
version: 1
roles:
  editor:
    - selector: '**'
      rules: { create: yes, delete: yes, design: yes }
    - selector: 'src/pages/legal/**'
      rules: { edit: no, onViolation: block }
---

A lock holds for a page that is moved away.
