---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, design: yes, css: yes }
    - selector: 'page.jay-html#legal'
      rules: { edit: no, onViolation: block }
---

Moving a part out of a locked part and editing it there is still an edit of the locked part.
