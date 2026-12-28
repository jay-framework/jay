---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly, publish: direct }
---

Changing an attribute of an existing element, here `target`, is not design-system-only (DL#233: additions only).
