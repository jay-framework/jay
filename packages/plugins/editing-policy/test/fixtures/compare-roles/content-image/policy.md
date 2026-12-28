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

Images, videos and link addresses are content.
