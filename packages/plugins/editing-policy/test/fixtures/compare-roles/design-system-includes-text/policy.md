---
version: 1
roles:
  composer:
    - selector: '**'
      rules: { design: designSystemOnly }
  look:
    - selector: '**'
      rules: { design: designSystemOnly, content: no }
  part:
    - selector: '**'
      rules: { content: no }
    - selector: 'src/pages/page.jay-html#hero'
      rules: { design: designSystemOnly }
  closed:
    - selector: '**'
      rules: { design: designSystemOnly }
    - selector: 'src/pages/page.jay-html#hero'
      rules: { content: no }
  nodesign:
    - selector: '**'
      rules: { design: designSystemOnly }
    - selector: 'src/pages/page.jay-html#hero'
      rules: { design: no }
---

`designSystemOnly` includes `content`, in the cascade as `yes` does.
