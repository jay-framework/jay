---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, design: yes, css: yes }
    - selector: 'page.jay-html#legal'
      rules: { edit: no, onViolation: block }
  opened:
    - selector: '**'
      rules: { content: yes, design: yes, css: yes }
    - selector: 'page.jay-html#legal'
      rules: { edit: no, onViolation: block }
    - selector: '**/page.jay-html#contact'
      rules: { content: yes }
---

A nested part that opens its text only: the rest still inherits the lock.
