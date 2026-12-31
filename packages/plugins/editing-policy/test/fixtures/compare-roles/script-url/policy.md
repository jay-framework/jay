---
version: 1
roles:
  writer:
    - selector: '**'
      rules: { content: yes }
  designer:
    - selector: '**'
      rules: { design: yes }
  developer:
    - selector: '**'
      rules: { content: yes, code: yes }
---

A `javascript:` address runs for visitors, so `content` or `design` is not enough.
