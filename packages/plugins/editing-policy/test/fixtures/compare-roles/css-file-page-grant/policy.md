---
version: 1
roles:
  offers:
    - selector: 'src/pages/offers/**'
      rules: { design: yes }
  site:
    - selector: '**'
      rules: { design: yes }
  closed:
    - selector: '**'
      rules: { design: yes }
    - selector: 'src/styles/**'
      rules: { design: no }
---

A grant on a page folder covers the stylesheet in it.
