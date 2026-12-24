---
version: 1
roles:
  nodesign:
    - selector: '**'
      rules: { content: yes, design: no }
  notext:
    - selector: '**'
      rules: { content: no, design: designSystemOnly }
---

A changed region prop on an unmodified region body is not a re-flatten.
