---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, design: yes, css: yes }
    - selector: 'page.jay-html#legal'
      rules: { edit: no, onViolation: block }
---

One name under two parents inherits two different answers.
