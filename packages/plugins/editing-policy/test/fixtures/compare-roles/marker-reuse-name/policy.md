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

And putting a known name on another element.
