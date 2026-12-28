---
version: 1
roles:
  more:
    - selector: '**'
      rules: { design: yes, publish: review }
    - selector: 'src/pages/page.jay-html#free'
      rules: { publish: direct }
  cont:
    - selector: 'src/pages/page.jay-html#hero'
      rules: { design: yes, content: no }
    - selector: 'src/pages/page.jay-html#text'
      rules: { content: yes }
---

`publish: direct` is more than the section gives, and so is `content`.
