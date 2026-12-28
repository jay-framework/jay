---
version: 1
roles:
  lead:
    - selector: 'src/pages/offers/**'
      rules: { policy: yes, code: yes }
    - selector: 'src/pages/offers/page.jay-html#lock'
      rules: { edit: no }
  lead2:
    - selector: 'src/pages/offers/**'
      rules: { policy: yes, code: yes }
    - selector: 'src/pages/offers/page.jay-html#lock'
      rules: { content: no }
---

`policy` and `code` on one page folder open its markers and `page.ts`, and nothing else. A marker that locks its part stays locked.
