---
version: 1
roles:
  reviewed:
    - selector: '**'
      rules: { design: yes, publish: review }
  verified:
    - selector: '**'
      rules: { design: designSystemOnly, publish: direct }
---

The second role allows the change only after verification, but then publishes directly.
