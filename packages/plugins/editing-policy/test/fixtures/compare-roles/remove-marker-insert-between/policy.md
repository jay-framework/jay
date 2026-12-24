---
version: 1
roles:
  client:
    - selector: '**'
      rules: { content: yes, policy: yes }
    - selector: 'page.jay-html#x'
      rules: { content: no, onViolation: block }
---

The marker of `x` is removed inside `a`. Text inserted where `a` meets `x` could belong to either, so both judge it.
