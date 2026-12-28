---
version: 1
roles:
  designer:
    - selector: '**'
      rules: { design: yes, create: yes }
  writer:
    - selector: '**'
      rules: { content: yes }
  composer:
    - selector: '**'
      rules: { design: designSystemOnly }
  developer:
    - selector: '**'
      rules: { design: yes, create: yes, code: yes }
  hero:
    - selector: 'src/pages/page.jay-html#hero'
      rules: { design: yes }
---

The text of an inline script is not `content`.
