---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly, publish: direct }
---

A re-theme outside `<body>`, on `<html>`, is a design change of the file and is not design-system-only.
