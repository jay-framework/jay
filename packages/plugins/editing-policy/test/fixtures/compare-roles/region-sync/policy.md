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

A re-flatten of a region passes for any role.
