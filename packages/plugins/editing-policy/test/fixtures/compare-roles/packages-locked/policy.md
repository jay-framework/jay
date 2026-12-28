---
version: 1
roles:
  coder:
    - selector: '**'
      rules: { code: yes }
    - selector: '**/{package.json,yarn.lock}'
      rules: { code: no }
  reviewed:
    - selector: '**'
      rules: { code: yes }
    - selector: '**/{package.json,yarn.lock}'
      rules: { publish: review }
---

`code` without new packages.
