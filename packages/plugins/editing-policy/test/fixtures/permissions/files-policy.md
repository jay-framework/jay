---
version: 1
roles:
  owner:
    - selector: '**'
      rules: { code: yes }
  reviewed:
    - selector: '**'
      rules: { code: yes }
    - selector: '{package.json,yarn.lock}'
      rules: { publish: review }
  reader:
    - selector: '**'
      rules: { content: yes }
---

Files that `code` decides on.
