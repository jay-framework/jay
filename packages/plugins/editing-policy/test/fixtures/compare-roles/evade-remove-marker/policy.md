---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, design: yes, css: yes, policy: yes }
    - selector: 'page.jay-html#legal'
      rules: { edit: no, onViolation: block }
---

Dropping the marker of a locked part does not unlock what is inside it.
