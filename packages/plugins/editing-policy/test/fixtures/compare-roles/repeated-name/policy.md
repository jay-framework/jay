---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, design: yes, css: yes }
    - selector: 'page.jay-html#note'
      rules: { edit: no, onViolation: block }
  ds:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly }
---

An edit in the second element with the same name is not missed.
