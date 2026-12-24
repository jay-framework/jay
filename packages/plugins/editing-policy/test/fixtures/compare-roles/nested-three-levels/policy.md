---
version: 1
roles:
  middle:
    - selector: '**'
      rules: { content: no }
    - selector: 'page.jay-html#a'
      rules: { content: no, publish: direct }
    - selector: 'page.jay-html#b'
      rules: { content: yes, publish: review }
    - selector: 'page.jay-html#c'
      rules: { design: yes }
  outer:
    - selector: '**'
      rules: { content: no }
    - selector: 'page.jay-html#a'
      rules: { content: yes }
---

The nearest part that sets a rule wins, also for publish.
