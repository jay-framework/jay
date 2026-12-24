---
version: 1
roles:
  opened:
    - selector: '**'
      rules: { content: yes, design: yes, css: yes }
    - selector: 'page.jay-html#legal'
      rules: { edit: no, onViolation: block }
    - selector: '**/page.jay-html#contact'
      rules: { content: yes }
---

A marker added inside a locked part does not open it, although the policy opens that name.
