---
version: 1
roles:
  direct:
    - selector: '**'
      rules: { create: yes, delete: yes }
  half:
    - selector: '**'
      rules: { create: yes, delete: yes }
    - selector: 'src/pages/new/**'
      rules: { publish: review }
---

A move publishes directly only if both sides do.
