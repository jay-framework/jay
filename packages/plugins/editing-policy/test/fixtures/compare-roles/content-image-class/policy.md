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

A class on the image is design, and a new address next to it is still content.
