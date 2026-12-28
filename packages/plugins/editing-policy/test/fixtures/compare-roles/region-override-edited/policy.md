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

Changing the value of an override that was already there is a restyle too.
