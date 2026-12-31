# Editing policy — authoring `jay-policy.md` and running `compare`

Own the project's editing policy: the `jay-policy.md` rules, and the `editing-policy compare` gate that
enforces them on a change before it reaches production.

`jay-policy.md` at the project root is the source of truth for who may change what. It is YAML
frontmatter (the rules) plus a markdown body (the human/agent guideline). The policy is always read
from the **baseline**, so a candidate cannot loosen its own rules.

## Format

```yaml
---
version: 1
defaultRole: client # fail-safe role when the caller passes none
templates: ['src/components/templates/**'] # components that are templates (DL#196)
correctness:
  validate: true # candidate must pass `jay-stack validate`
roles:
  client:
    - selector: '**' # role baseline (needs a "**" fallback)
      rules:
        {
          content: yes,
          design: designSystemOnly,
          create: from-template,
          code: no,
          publish: review,
          onViolation: review,
        }
    - selector: 'src/pages/legal/**' # a more specific selector wins per rule
      rules: { edit: no, onViolation: block }
    - selector: 'src/components/templates/**' # templates are the designer's — locked for the client
      rules: { edit: no, onViolation: block }
    - selector: 'src/pages/page.jay-html#pricing-card' # a jay-policy-marked part (see the designer guide)
      rules: { design: no, content: yes }
---
# Guidelines for agents editing this project ...
```

## Selectors

One kind: a glob over project-root-relative file paths, optionally followed by `#<name>` to target a
`jay-policy="<name>"` marker. Routes are folders under `src/pages`, so address a route by its folder
(`src/pages/products/[slug]/**`) and the home page by `src/pages/page.jay-html`. Shorthand:
`<folder>#<name>` means that folder's `page.jay-html`. The whole project is compared — **components are
governed too** (a component's `.jay-html`/`.ts`/`.css` is judged by the selectors matching its path).

## Rules (what each governs is decided by file type)

| Rule                | Values                                   | Governs                                                                                                                                                                          |
| ------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content`           | yes / no                                 | In `.jay-html`: text, the address and alt text of images and media, `href` of links, content tags (`<strong>`, `<li>`, `<p>`, …), and text color and font from the design tokens |
| `design`            | yes / no / designSystemOnly              | In `.jay-html`: structure, classes, styles and `<style>`. Also `.css` files and component `.jay-html` files. `yes` includes `content`, and so does `designSystemOnly`            |
| `code`              | yes / no                                 | Every other file: `.ts`, `.jay-contract`, `package.json`, lockfiles, config, markdown. Also adding and deleting them, and `<script>` elements in `.jay-html`                     |
| `create` / `delete` | yes / no (`create` also `from-template`) | Pages only: a `page.jay-html` under `src/pages`. A page's `page.ts` still needs `code`                                                                                           |
| `policy`            | yes / no                                 | `jay-policy` markers and the policy file (default **no**)                                                                                                                        |
| `overrideRoute`     | any / from-template / no                 | Page folders overriding a plugin route                                                                                                                                           |
| `edit`              | no                                       | Locks a selector entirely                                                                                                                                                        |
| `publish`           | direct / review                          | Publish directly or route to the admin                                                                                                                                           |
| `onViolation`       | review / block                           | Disposition when a rule is violated                                                                                                                                              |

Images, fonts and media files are not governed. `css`, `dependencies`, `config` and `rename` no longer exist;
`validate` names the replacement.

- **`design: yes` and `designSystemOnly` include `content`**, also from another selector. To allow the look but not the text, set
  `content: no` on the same or a nearer selector. An explicit `design: no` also denies content tags and
  token styles, so `content: yes, design: no` opens only the text, images and links that are there.
- **`design: designSystemOnly`** allows adding regions of the design system exactly as `jay-stack sync` writes
  them, with their CSS and the imports of their templates, and plain elements with token styles.
- **A `<script>` in a page or component needs `code`**, to add, change or remove it, also in a new page. It runs
  for the whole page, so `design` on a section can't cover it. Jay's own `application/jay-…` scripts are not code.
- **An address that runs code needs `code` too**, next to `content` or `design`: `javascript:` or `vbscript:` in
  `href`, `xlink:href`, `src`, `action`, `formaction` or `data`, or in an animation, and any `srcdoc`.
- **CSS needs `design` wherever it reaches.** A rule in `@scope (.hero) to (.price)` needs it at the parts that
  contain or are inside `.hero`. Any other rule in a `<style>` needs it for the whole file.
- **Moving a file** is a removal at the old path and an addition at the new one; both have to be allowed.
- **Deleting a page** needs only `delete`, also when it has locked parts. Removing a component's `.jay-html`
  needs `design` for the file and for each marked part in it.

### Recipes

```yaml
# a designer: pages and their look, no code
- selector: '**'
  rules: { design: yes, create: yes, delete: yes, code: no }
# …but not the shared stylesheets
- selector: 'src/styles/**'
  rules: { design: no }

# code, but no new packages
- selector: '**'
  rules: { code: yes }
- selector: '**/{package.json,yarn.lock}'
  rules: { code: no }

# a designer who owns one section, and may mark the elements in it for others
- selector: 'src/pages/page.jay-html#hero'
  rules: { design: yes }

# the lead of one area: markers and page.ts there, and nowhere else
- selector: 'src/pages/offers/**'
  rules: { policy: yes, code: yes }
```

**Role names** are lowercase letters, digits and hyphens, start with a letter and have at most 36 characters
(`validate` reports others), so a list of roles can be joined with commas.

**Resolution:** per rule, the nearest matching selector decides: a `#name` of the element's own part, then of
the part around it, and last the selectors without `#name`. At the same level, more literal path segments win
over globs; equal specificity → the stricter value. So a part inside a locked part (`edit: no`) is locked, and
its own selector opens only the rules it sets. A rule no matching selector sets is
**denied** for non-admin roles (fail-closed). Across rules, the strictest `onViolation` wins.
`designSystemOnly`, `create: from-template`, and a re-flatten (`sync`) are verified against the real
tree (tokens / `template=` provenance); anything unprovable stays a `review`, never auto-published.

**Several roles:** a user may hold more than one. A change passes if **any** of the roles allows it, and
publishes directly if a role that allows it has `publish: direct` (the default). If none allows it, the result
is `block` only if all of them say `block`. Across changes, the strictest result wins.

## Validating the policy file

`jay-stack validate` runs the policy-file validator (via the `projectValidators` hook): it reports
bad YAML, unknown versions/rules/values, unparsable selectors, rules on selectors that can't carry
them, duplicate selectors, and warnings (no `**` fallback, selectors matching nothing, missing body).
Run it in CI whenever `jay-policy.md` changes.

## Running the `compare` gate

`editing-policy compare` classifies the changes between two project trees, resolves them against a
role, and prints a report. It is **pure** — no git, install, or network: the caller (e.g. the publish
job) checks out the baseline and candidate into two directories and passes them in.

```bash
editing-policy compare \
  --baseline <dir> \        # the tree to compare against (e.g. main)
  --candidate <dir> \       # the proposed tree
  --role <name> \           # repeat for a user with several roles; required unless the policy sets defaultRole
  [--policy <file>] \       # default: <baseline>/jay-policy.md
  [--validated] \           # assert the candidate passed `jay-stack validate` (for correctness.validate)
  [--json]                  # default output: a markdown report
```

Exit codes mirror the disposition — wire them into the job:

| Exit | Disposition | Meaning                                                      |
| ---- | ----------- | ------------------------------------------------------------ |
| `0`  | PUBLISH     | no findings — publish directly                               |
| `10` | REVIEW      | route to the admin (findings and/or `publish: review`)       |
| `11` | BLOCK       | a `block` violation — do not publish                         |
| `1`  | —           | tool error (unknown or empty role, missing policy, bad args) |

The markdown report (disposition, findings with suggestions, change summary) is written for an agent:
paste it back to the authoring agent as its fix task. Use `--json` (`{ disposition, findings, changes,
policyHash }`) when a job consumes the result programmatically or combines it with an LLM verdict.

```bash
# typical publish-job shape
git worktree add /tmp/base origin/main
git worktree add /tmp/head "$CANDIDATE_SHA"
editing-policy compare --baseline /tmp/base --candidate /tmp/head --role "$ROLE" --json > verdict.json
case $? in 0) publish ;; 10) request_review ;; 11) block ;; *) fail ;; esac
```

## Asking what a role may change (for an editor)

`@jay-framework/editing-policy/permissions` answers without a candidate. It is one small file without imports,
so it runs in a browser and in Node. It doesn't parse the policy file: the server does, and sends the result as JSON.

```ts
// server
import { parsePolicy } from '@jay-framework/editing-policy/api';

const policy = parsePolicy(baselinePolicyText); // the published version, never the working copy
```

Use the same version of the package on both sides, and don't store the JSON: the policy file is the source.

```ts
// browser, with the `policy` that the server sent
import { permissionsAt, describeRole } from '@jay-framework/editing-policy/permissions';

const roles = ['client', 'designer'];

// one element: `file` and `node.policy` come from the source-editing inspector
const { edits, rules, decidedBy, onViolation } = permissionsAt(policy, roles, file, node.policy);

// one line for a role picker, at most 450 characters
describeRole(policy, 'client');
```

**`edits`** says what one edit at this place leads to: `publish`, `review` or `denied`. Use it to draw an editor.

| Key            | Edit                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------ |
| `content`      | text, images, links                                                                        |
| `contentTags`  | adding or removing content tags, text color and font from the tokens                       |
| `designSystem` | adding regions of the design system, unchanged                                             |
| `design`       | any other design change                                                                    |
| `changePart`   | adding, removing or moving the innermost marked part itself (absent outside a marked part) |

- One edit can be of several kinds, and a publish follows its strictest change. Removing a marked element is
  `changePart` there and `design` in the part around it.
- `denied` leads to `onViolation`; with `designSystemOnly`, always to a review.
- `rules` and `decidedBy` explain the policy: the value of each rule, and the role and selector behind it.
  `rules.publish` is `direct` only if every kind of edit that is allowed there publishes directly.
- `permissionMap(policy, roles, file, source)` gives the same for every part of a page. It parses HTML, so it is
  only in `@jay-framework/editing-policy/api`, for Node.
- **The editor's server decides which roles a user has.** Never take roles from the browser, and never read the
  policy from the working copy: a user could then loosen their own rules.
- The answers are advice for a UI. `compare` is the gate: only it sees the edit itself.
