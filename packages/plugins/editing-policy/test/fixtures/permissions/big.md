---
version: 1
roles:
  big:
    - selector: '**'
      rules: { content: yes, design: designSystemOnly, publish: review }
    - selector: 'src/pages/section-00/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-01/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-02/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-03/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-04/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-05/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-06/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-07/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-08/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-09/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-10/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-11/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-12/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-13/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-14/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-15/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-16/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-17/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-18/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-19/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-20/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-21/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-22/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-23/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-24/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-25/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-26/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-27/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-28/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-29/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-30/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-31/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-32/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-33/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-34/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-35/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-36/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-37/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-38/with-a-long-folder-name/**'
      rules: { edit: no }
    - selector: 'src/pages/section-39/with-a-long-folder-name/**'
      rules: { edit: no }
  huge:
    - selector: '**'
      rules: { content: yes }
    - selector: 'src/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/**'
      rules: { edit: no }
  empty: []
  locked:
    - selector: '**'
      rules: { edit: no, content: yes }
---

# Too many selectors to describe
