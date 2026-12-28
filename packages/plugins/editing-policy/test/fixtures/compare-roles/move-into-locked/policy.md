---
version: 1
roles:
  editor:
    - selector: '**'
      rules: { create: yes, delete: yes, design: yes }
    - selector: 'src/pages/legal/**'
      rules: { edit: no, onViolation: block }
---

Nothing can be moved into a locked folder.
