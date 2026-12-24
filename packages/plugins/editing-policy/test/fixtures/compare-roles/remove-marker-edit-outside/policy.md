---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, policy: yes }
    - selector: 'page.jay-html#x'
      rules: { content: no, onViolation: block }
---

The marker of `x` is removed inside `a`. Only an edit of what was in `x` is judged by `x`'s rules.
