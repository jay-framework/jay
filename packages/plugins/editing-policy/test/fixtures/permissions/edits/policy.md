---
version: 1
roles:
  writer:
    - selector: '**'
      rules: { content: yes }
  textonly:
    - selector: '**'
      rules: { content: yes, design: no }
  stylist:
    - selector: '**'
      rules: { design: yes, publish: review }
    - selector: '**#locked'
      rules: { edit: no }
    - selector: '**#restricted'
      rules: { content: no }
    - selector: '**#direct'
      rules: { publish: direct }
  composer:
    - selector: '**'
      rules: { design: designSystemOnly }
  marker:
    - selector: '**'
      rules: { policy: yes }
  hero:
    - selector: '**#hero'
      rules: { design: yes }
  child:
    - selector: '**#child'
      rules: { design: yes }
  closed:
    - selector: '**'
      rules: { edit: no, onViolation: block }
---

The table of `edits` in DL#291 §10.
