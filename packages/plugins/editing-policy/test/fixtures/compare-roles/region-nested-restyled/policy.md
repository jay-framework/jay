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

A restyle of a region nested in the marked one is not a re-flatten.
