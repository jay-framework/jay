---
version: 1
roles:
  writer:
    - selector: '**'
      rules: { content: yes, publish: review }
  editor:
    - selector: '**'
      rules: { content: yes, publish: direct }
  unset:
    - selector: '**'
      rules: { content: yes }
---

Both roles allow the change; one of them publishes directly.
