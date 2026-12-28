---
version: 1
roles:
  designer:
    - selector: '**'
      rules: { design: yes }
  marker:
    - selector: '**'
      rules: { design: yes, policy: yes }
  writer:
    - selector: '**'
      rules: { content: yes }
---

Unmarked content around sections is not a marker change.
