---
version: 1
defaultRole: client
templates: ['src/components/templates/**']
roles:
  developer:
    - selector: '**'
      rules:
        {
          code: yes,
          content: yes,
          design: yes,
          create: yes,
          delete: yes,
          policy: yes,
          publish: direct,
        }
  client:
    - selector: '**'
      rules:
        {
          code: no,
          content: yes,
          design: designSystemOnly,
          create: from-template,
          delete: no,
          publish: review,
          onViolation: review,
        }
    - selector: 'src/components/templates/**'
      rules: { edit: no, onViolation: block }
    - selector: 'src/pages/legal/**'
      rules: { edit: no, onViolation: block }
---

# Editing policy

Clients may edit content and swap design-system elements; developers have full access.
