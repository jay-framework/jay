---
version: 1
roles:
  client:
    - selector: '**'
      rules: { create: from-template, delete: yes }
---

With `create: from-template` only a page built from a template can be moved.
