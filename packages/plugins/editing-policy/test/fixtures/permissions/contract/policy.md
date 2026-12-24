---
version: 1
roles:
  writer:
    - selector: '**'
      rules: { content: yes, publish: direct }
  marker:
    - selector: '**'
      rules: { policy: yes, publish: review }
  guarded:
    - selector: '**'
      rules: { design: designSystemOnly, publish: direct, onViolation: block }
---

What `publish` and `onViolation` of a query promise about `compare`.
