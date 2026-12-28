---
version: 1
defaultRole: client
roles:
  client:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly, create: from-template, publish: review }
    - selector: 'pages/page.jay-html#price'
      rules: { content: no }
    - selector: 'pages/page.jay-html#legal'
      rules: { edit: no, onViolation: block }
    - selector: '**/page.jay-html#contact'
      rules: { content: yes }
  stylist:
    - selector: '**'
      rules: { design: yes, publish: direct }
  coder:
    - selector: '**'
      rules: { code: yes, content: yes, publish: direct, onViolation: block }
    - selector: 'package.json'
      rules: { code: yes, publish: review }
---

# Role sets and permission queries
