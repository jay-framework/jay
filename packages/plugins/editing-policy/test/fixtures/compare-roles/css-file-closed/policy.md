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

It does not cover a shared stylesheet.
