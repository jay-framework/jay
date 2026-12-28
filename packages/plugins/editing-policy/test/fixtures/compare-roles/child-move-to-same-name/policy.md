---
version: 1
roles:
  section:
    - selector: '**'
      rules: { design: yes }
  closed:
    - selector: '**'
      rules: { design: yes }
    - selector: 'src/pages/page.jay-html#card'
      rules: { design: no }
---

A child that moves to another part of the same name is moved, although every count stays the same.
