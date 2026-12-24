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

A region body equal to its template does not excuse a changed region tag.
