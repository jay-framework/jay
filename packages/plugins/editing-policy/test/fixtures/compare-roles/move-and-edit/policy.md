---
version: 1
roles:
  mover:
    - selector: '**'
      rules: { create: yes, delete: yes }
  editor:
    - selector: '**'
      rules: { create: yes, delete: yes, content: yes }
  local:
    - selector: '**'
      rules: { create: yes, delete: yes }
    - selector: 'src/pages/offers/**'
      rules: { content: yes }
---

An edit during a move is judged at the new place.
