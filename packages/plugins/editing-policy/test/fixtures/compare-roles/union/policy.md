---
version: 1
roles:
  writer:
    - selector: '**'
      rules: { content: yes, publish: review }
  stylist:
    - selector: '**'
      rules: { design: yes, content: no, publish: direct }
  viewer:
    - selector: '**'
      rules: { content: no, design: no, onViolation: block }
---

Each role allows one of the two changes. Only the pair may make both.
