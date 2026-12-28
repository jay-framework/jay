---
version: 1
defaultRole: client
templates: ['src/components/templates/**']
correctness:
  validate: true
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
  designer:
    - selector: '**'
      rules:
        {
          design: yes,
          content: yes,
          create: yes,
          code: no,
          delete: no,
          policy: yes,
          publish: direct,
        }
    - selector: 'jay-policy.md'
      rules: { policy: no, onViolation: block }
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

Clients may edit content and swap design-system elements. Designers own layout and templates.
Developers have full access. Changes to this policy file need the `policy` right.
