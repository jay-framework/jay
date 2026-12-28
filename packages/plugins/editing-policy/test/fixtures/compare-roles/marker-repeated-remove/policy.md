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

Removing one of several sections with the same name needs `policy`.
