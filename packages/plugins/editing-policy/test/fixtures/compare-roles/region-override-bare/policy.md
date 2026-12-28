---
version: 1
roles:
  nodesign:
    - selector: '**'
      rules: { content: yes, design: no }
  dsonly:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly }
    - selector: 'templates/**'
      rules: { design: yes }
---

Nor does a bare `override`, which covers the whole element.
