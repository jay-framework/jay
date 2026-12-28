---
version: 1
defaultRole: client
roles:
  client:
    - selector: '**'
      rules:
        {
          content: yes,
          design: yes,
          code: yes,
          create: yes,
          delete: yes,
          policy: yes,
          publish: review,
        }
---

# Review-on-publish policy

Everything is allowed, but the client's work always routes to the admin (`publish: review`) — so a
clean candidate is REVIEW with no findings.
