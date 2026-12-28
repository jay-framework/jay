---
version: 1
roles:
  writer:
    - selector: '**'
      rules: { content: yes }
  stylist:
    - selector: '**'
      rules: { design: yes, content: no }
---

An `iframe` loads code, so its address is design.
