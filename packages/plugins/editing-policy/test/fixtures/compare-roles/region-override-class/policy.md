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

A new `override` mark does not turn a restyle into a re-flatten.
