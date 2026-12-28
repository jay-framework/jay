---
version: 1
roles:
  both:
    - selector: '**'
      rules: { design: yes }
  notext:
    - selector: '**'
      rules: { design: yes, content: no }
  hero:
    - selector: '**'
      rules: { content: no }
    - selector: 'src/pages/**'
      rules: { design: yes }
  system:
    - selector: '**'
      rules: { design: designSystemOnly }
---

`design: yes` covers the text and the CSS of a page. `designSystemOnly` covers the text.
