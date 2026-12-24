---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly, publish: direct }
---

Adding a bare element is design-system-only and publishes directly.
