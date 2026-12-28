---
version: 1
roles:
  coder:
    - selector: '**'
      rules: { code: yes }
---

The edit of a moved code file needs the same rule as the move, so it is not a second change.
