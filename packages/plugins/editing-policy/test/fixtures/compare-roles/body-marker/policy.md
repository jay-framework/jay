---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly, publish: direct }
---

A marker on `<body>` itself. Re-theming an existing element in it is not design-system-only.
