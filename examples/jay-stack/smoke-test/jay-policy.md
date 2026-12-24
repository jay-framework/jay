---
version: 1
defaultRole: client
roles:
  client: # restricted; needs review
    - selector: '**'
      rules: { content: yes, design: designSystemOnly, publish: review, onViolation: review }
    - selector: 'src/pages/policy/page.jay-html#price'
      rules: { content: no }
    - selector: 'src/pages/policy/page.jay-html#pricing-card'
      rules: { design: no }
    - selector: 'src/pages/policy/page.jay-html#legal'
      rules: { edit: no, onViolation: block }
    - selector: 'src/pages/policy/page.jay-html#legal-contact' # opens the text only; design stays locked
      rules: { content: yes }
  copywriter: # text only, with review
    - selector: '**'
      rules: { content: yes, publish: review }
  stylist: # design only, publishes directly
    - selector: '**'
      rules: { design: yes, css: yes, publish: direct }
  developer: # everything
    - selector: '**'
      rules:
        {
          content: yes,
          design: yes,
          css: yes,
          code: yes,
          dependencies: yes,
          config: yes,
          create: yes,
          delete: yes,
          rename: yes,
          policy: yes,
          publish: direct,
        }
---

# Editing policy of the smoke test

A demo with one role per kind of policy. `src/pages/policy/page.jay-html` has a part for each case.
Open `/what-is-this.html`, choose the page `/policy` and pick roles to see what they may change.

- **client** edits text and adds design-system elements. Prices, the pricing card's design and the
  legal section are not theirs; only the contact line in the legal section is open, for its text.
- **copywriter** edits text everywhere, with review.
- **stylist** changes design and CSS, and publishes directly.
- **developer** may change everything.
