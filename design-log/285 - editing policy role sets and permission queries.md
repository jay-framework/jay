# Design Log #285 — Editing policy: role sets and permission queries

**Status:** [Implemented] — approved and implemented 2026-12-24
**Packages:** `packages/plugins/editing-policy` (`@jay-framework/editing-policy`); one small addition each in `compiler-jay-html` and `stack-server-build` for the inspector (Q5)
**Extends:** DL#231 (policy, `compare`), DL#233 (semantic verification), DL#219 (source-editing inspector)

## Decisions for the Implementer (TL;DR)

Settled:

1. **Role sets with union semantics.** `comparePolicy`, `permissionsAt` and `permissionMap` take `string | string[]`. A change passes if **any** role's most specific matching selector allows it. It publishes `direct` if any role that allows it has `direct`. `onViolation` applies only when no role allows it.
2. **The CLI repeats the flag:** `compare --role client --role designer`. This revises DL#231 TL;DR 5 / §6.6, where `--role` takes one role. One role, as a string or one flag, keeps working with the same output.
3. **Two pure queries, by part and not by line.** `permissionsAt(policy, roles, file, parts?)` takes the chain of `jay-policy` parts around the element, outermost first. `permissionMap` lists every part of a file. They read no files.
4. **`describeRole(policy, role)`** returns a one-line summary of at most 450 characters, so it fits a 500-character description with a short prefix.
5. **Role names must match `^[a-z][a-z0-9-]{0,35}$`**; `jay-stack validate` fails otherwise. A role list can then be joined with commas (an env var carries one), and a consumer can put a 14-character label before a name inside a 50-character limit.
6. **The inspector names the parts around a DOM element.** `jay:inspectResult` gets `node.policy`, so in `<p>Price <span jay-policy="price">9</span></p>` the `<p>` has no part (the file's rules apply) and the `<span>` has `['price']`. A second message, `jay:inspectParts`, lists the boxes of all parts on the page for a tint.
7. **Dispositions order `BLOCK` < `REVIEW` < `PUBLISH`.** Across roles, for one change, the most permissive wins. Across changes, the strictest wins: one change that needs review sends the whole publish to review.
8. **The dev server knows nothing about roles.** It reports parts only. The editor's server decides which roles the user holds and passes them to every query (Q13).
9. **The smoke-test example shows all of it:** a policy file, a `/policy` page, and roles and permissions in `what-is-this.html` (Design §8).
10. **Parts inherit, like CSS.** For each rule separately, the nearest part that sets it wins: the element's own part, then each part around it, then the file's path selectors. A marker inside a part with `edit: no` stays locked until a selector for that marker says otherwise (Q14). This revises DL#231 §6.1.

Constraints that are easy to miss:

11. **Resolve each role separately, then combine.** Never merge the roles' selectors into one list: one role's `edit: no` would override another role's `yes`.
12. **Semantic verification (DL#233) runs per role, before combining.** A role with `designSystemOnly` allows a change only once the verifier passes it.
13. **Shipped `compare` does not follow DL#231's "innermost part" rule in three cases** (see Problem). It is fixed here (Q1); otherwise the queries and `compare` disagree.
14. **That fix must move the DL#233 verifiers with it.** On their own they would pass edits they never looked at (see Design §5).

## Background

DL#231 gave the policy file and `compare`: two project trees and one role in, `PUBLISH` / `REVIEW` / `BLOCK` out. DL#233 made `designSystemOnly`, `from-template` and `sync` provable.

Two consumers need more. A site editor (AIditor) shows what the user may change at each element while they edit: a hover outline, enabled and disabled actions, a tint over a whole file, and a badge for pending changes. A publish step checks a change against all the roles a user holds.

## Problem

- `ComparePolicyInput.role` is one string (`compare.ts:22` ✅). On the CLI a repeated `--role` silently keeps the last one (`bin/compare.ts:40` ✅ read).
- There is no way to ask "what may this role change here?" without a candidate tree.
- An editor cannot tell which part a DOM element belongs to. The inspector resolves an element, but its reply locates it only by `lines` (`generate-client-script.ts` `__jayResolveElement` ✅ read), and two elements can share a line. `jay-policy` never reaches the DOM (`jay-html-compiler-shared.ts:225` ✅).
- Role names are not checked (`check-policy.ts:72` ✅ read).

**Attribution in shipped `compare` differs from DL#231 §6.1.** All rows ✅ run against `classifyJayHtmlFile`, 2026-12-24:

| Edit                                              | DL#231 §6.1                           | Shipped                                                                                      |
| ------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------- |
| Text in part `inner`, nested in part `outer`      | one change, in `inner`                | two changes, in `inner` **and** `outer`; a locked `outer` blocks an edit that `inner` allows |
| Text in the **second** element with the same name | governed like the first ("one group") | **no change at all**, so it publishes unchecked                                              |
| `class` or a prop on the marked element's own tag | in that part                          | in the file, outside the part                                                                |

Cause: `markerMap` keeps the first element per name, `classifyBody` walks into nested parts, and `neutralizeMarked` empties every same-name element but leaves its tag (`classify-jay-html.ts:13`, `:76`, `:125` ✅).

## Prior Art / Adjacent Mechanisms

| Mechanism                                                             | Solves / constrains                                                                                                                                            |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolveRule`, `decide` (`resolve.ts:96`, `:124` ✅)                  | Most-specific resolution for one role, including `edit: no`. Run once per role; the comparison **gains nearness** before specificity (Design §2)               |
| `applySemanticUpgrades` (`compare.ts:222` ✅)                         | Verifies one role's denials. **Changed** to run per role                                                                                                       |
| `selectorMatches({ path, section })` (`selector.ts:63` ✅)            | Needs only a path and part names, so a location can be resolved without a diff. **Extended** from one name to a chain                                          |
| `policyMarkerNames` (`scan-project.ts:54` ✅)                         | Names only, no nesting. Not enough for `permissionMap`, which needs chains; `parts.ts` provides them                                                           |
| `injectDevMarkers` (`inject-dev-markers.ts:56` ✅)                    | Stamps `jay-dev-*` attributes on every element under `<body>` from the original source, dev only, for both SSR and hydration. **Extended** with the part chain |
| `jay:inspectResult` (DL#219, `agent-kit/devops/source-editing.md` ✅) | Point or rectangle → element. **Extended** with `node.policy`                                                                                                  |
| `checkPolicy` (`check-policy.ts:27` ✅)                               | Home of the role-name rule                                                                                                                                     |
| `admin` (`compare.ts:155` ✅)                                         | Skips all rules; still subject to `correctness`                                                                                                                |

**Null hypothesis.** Could callers run `compare` once per role and take the best result? No. If one role allows only the text edit and another only the style edit, both runs fail while the union passes. Could the editor build a fake candidate per element to ask `compare`? That needs one edit per rule per element, and says nothing about which selector decided. Could the editor find the part from `lines` and the source? Not when two parts share a line.

## Questions and Answers

Answered by the owner, 2026-12-24:

- **Q1. Fix the three attribution cases in `compare` as part of this work?**
  A. Yes. The queries promise one part per element. Without the fix the editor shows "allowed" where `compare` blocks (nesting, own tag), and "denied" where `compare` sees nothing (repeated name). Single-role results change in exactly those cases.
- **Q2. No role allows the change, and the roles differ on `onViolation`. Which wins?**
  A. `review`. The order is block < review < publish, and a union takes the most permissive. An unset `onViolation` is `review`, as today. So adding a role never makes a result worse.
- **Q3. What does an unset `publish` count as?**
  A. `direct` (publish without admin review), as shipped (`compare.ts:172` ✅). In a set, a role that allows a change and omits `publish` therefore makes that change direct.
- **Q4. What is the single `rules.publish` value when the kinds of edit differ, e.g. text allowed with `review` and design with `direct`?**
  A. `review`. One change that requires review makes the whole publish require review; only when everything is direct is it direct. `compare` already works this way across changes (`dispositionFrom`, `compare.ts:125` ✅).
- **Q5. How does the editor say which element it asks about?**
  A. By DOM element, not by line. The editor protocol is about elements; its lines are only a reference for editing the source. The editor is told the part of each element, so a `<p>` and a marked `<span>` inside it get different answers. This replaces the first proposal, `permissionsAt(…, source, lines)`.
- **Q12. How does the editor draw the tint without reading the iframe's DOM?**
  A. Through the inspector's postMessage API, like everything else: the editor draws an overlay above the iframe from bounding boxes. `jay:inspectPoint` / `jay:inspectRect` answer for one element, so a new `jay:inspectParts` returns the boxes of all parts. Probing the page point by point was rejected: slow, and it misses small or covered parts.
- **Q13. Who matches the user to roles: the dev server or the editor?**
  A. The editor. The dev server takes no role list, at startup or later, and its inspector messages carry none. The policy file says which roles exist and what they may do; who holds them is outside this repo (DL#231 TL;DR 5). The editor's **server** gets the user's roles from its environment, for example an env var with a comma-separated list, and passes them to the queries. The publish step passes the same roles to `compare`. So a role change needs no dev-server restart, and one dev server can serve users with different roles. The editor must not take the roles from the browser: the user could pick their own. No roles means `defaultRole`; an unknown role is an error (Q9).
- **Q14. Does a part nested in another part inherit its rules?**
  A. Yes, a cascade like in CSS. Under DL#231 §6.1 a nested part falls back to the file's selectors, so a marker inside a locked section would silently unlock that spot. With inheritance a forgotten rule leaves it locked. Every rule inherits by itself, including `publish` and `onViolation`: `content: yes` on a nested part opens its text and nothing else.
  Two points where the CSS comparison needs care. Nearness comes before specificity, as with inheritance in CSS: a part's own selector beats any selector of the part around it. And `**` is **not** like the CSS `*` selector: path selectors apply to the file, the outermost level, not to each element. Otherwise `**` would override every inherited rule.

Answered by the code:

- **Q6. `ParsedPolicy`?** The shipped type is `PolicyFile`, returned by `parsePolicy(text)`. Use it; no alias.
- **Q7. `decidedBy` as a full `Record`?** No, `Partial`. When no selector sets a rule there is no selector to name. A missing key means "denied by default".
- **Q8. Is `overrideRoute` in the result?** No. No change kind maps to it (`ruleForKind`, `resolve.ts:32` ✅), so `compare` never enforces it, and reporting it would be a false promise.
- **Q9. Empty array, duplicates, unknown role?** `[]` means no role given: `defaultRole`, or an error without one. Duplicates are dropped. Any unknown name is a tool error even if others are known, as for one role today.
- **Q10. A marker the user just added?** The rendered page and the working copy have it, so the query follows it while `compare` does not. `compare` reports that marker as a `policy` change and stays the authority.
- **Q11. Why a new attribute instead of letting `jay-policy` through?** `jay-policy` is stripped on purpose (DL#231 §6.1), and on a region it sits on a `<jay:…>` tag that never becomes an element. `jay-dev-*` is dev-only and already flows to both render targets.

## Design

### 1. API (`lib/api.ts`)

```ts
type Roles = string | string[];

type Rule =
  | 'content'
  | 'design'
  | 'css'
  | 'code'
  | 'dependencies'
  | 'config'
  | 'create'
  | 'delete'
  | 'rename'
  | 'policy';

type YesNo = 'yes' | 'no';
type EffectiveRules = Record<Exclude<Rule, 'design' | 'create'>, YesNo> & {
  design: YesNo | 'designSystemOnly';
  create: YesNo | 'from-template';
  publish: 'direct' | 'review'; // Q4
};

interface Permissions {
  rules: EffectiveRules;
  decidedBy: Partial<Record<Rule, { role: string; selector: string }>>; // Q7
  onViolation: 'review' | 'block';
}
interface PartPermissions {
  parts: string[]; // outermost first; [] = the file outside any part
  rules: EffectiveRules;
  onViolation: 'review' | 'block';
}

function permissionsAt(
  policy: PolicyFile,
  roles: Roles,
  file: string,
  parts?: string[], // jay-policy parts around the element, outermost first; default []
): Permissions;
function permissionMap(
  policy: PolicyFile,
  roles: Roles,
  file: string,
  source: string,
): PartPermissions[];
function describeRole(policy: PolicyFile, role: string): string;

interface ComparePolicyInput {
  role?: Roles; // was: string
  // rest unchanged
}
interface Change {
  section?: string; // innermost part, as today
  within?: string[]; // new: the parts around it, outermost first; only when nested
  // rest unchanged
}
```

`file` is project-root-relative with `/` separators, as in selectors. All rules are always present; which ones matter depends on the file type (DL#231 §6.1).

New files: `lib/policy/roles.ts` (`resolveRoles`), `lib/changes/parts.ts` (parts of a jay-html file with their chains, for the classifier and `permissionMap`), `lib/permissions/{permissions,describe-role}.ts`.

### 2. Resolving and combining

**One role: the cascade.** A selector with `#name` matches a location if `name` is anywhere in its chain; a selector without one matches by path. Among the matches that set a rule:

1. the nearest wins: the innermost matching part, then outward, then the file;
2. at the same level, the more specific selector wins (DL#231 §6.1: literal segments before globs);
3. at equal specificity, the stricter value wins.

`edit: no` takes part as a value for every rule, as today. In code this is one change in `mostSpecific` (`resolve.ts:76` ✅ read): compare the match's depth in the chain first, then the existing specificity.

For `<section jay-policy="legal">` around `<p jay-policy="legal-contact">`:

| Selectors for the role                 | Text of the `<p>` | Class of the `<p>` |
| -------------------------------------- | ----------------- | ------------------ |
| `**`: all yes                          | yes               | yes                |
| … and `#legal`: `edit: no`             | no                | no                 |
| … and `#legal-contact`: `content: yes` | **yes**           | no, from `#legal`  |

**Several roles.** Each role runs its own cascade first; then the results are combined.

`resolveRoles(policy, roles)` handles Q9 for every entry point. It checks names with `Object.hasOwn`: today's `role in policy.roles` accepts `constructor` (✅ run), which also matches the new name rule. If the set contains `admin`, the result is `admin`'s.

```mermaid
flowchart TD
  C[change] --> D["decide() for each role"]
  D --> V["denied with a verifiable rule: run the DL#233 verifier for that role"]
  V --> A{any role allows?}
  A -- yes --> P{any allowing role direct?}
  P -- yes --> PUB[passes, direct]
  P -- no --> REV[passes, publish review]
  A -- no --> F["one finding, review if any role gives review"]
```

- **When to verify.** Skip the verifier only once a role that allows the change also publishes `direct`. If role A allows with `review` and role B has `designSystemOnly` with `direct`, B still has to be checked.
- **`sync`** stays allowed for every role (DL#231 Q10).
- **One finding per denied change,** not one per role. `ruleId`, `selector` and `role` come from the role closest to allowing it: conditional value, then explicit `no`, then unset; ties go to the caller's order. The shape of `Finding` does not change.
- A denial by `designSystemOnly` or `from-template` is always `review`, whatever `onViolation` says (`resolve.ts:164` ✅). That stays.
- The `correctness.validate` finding and the report header list all roles: `Role: client, designer`.

### 3. CLI

`--role` accumulates. A `--role` with no value or an empty value is a tool error (exit 1), so an unset variable in a script cannot fall back to `defaultRole`. Exit codes and the `--json` shape are unchanged.

### 4. Queries

**Parts.** The file is the outermost part. Each element with `jay-policy` is a part: its own tag and its subtree, minus nested parts. Its chain is the names of all parts around it plus its own. Elements with the same chain are one group, so a `note` inside `legal` and a `note` elsewhere are two groups: both match `#note` selectors, but they inherit different rules. Files other than `.jay-html` have only the file part.

**`permissionsAt`:**

1. For each role, run the cascade (§2) for `file` and `parts`, so `edit: no` shows up as `no` on every rule. Unset is `no`.
2. Combine roles, most permissive first: `yes`, then the conditional value, then `no`. `decidedBy` names the winning role. On a tie, a role that publishes `direct` wins, then the caller's order.
3. `publish` (Q4) looks only at the rules for editing this file type: `content` / `design` / `css` for `.jay-html`, `code` for code files, and so on. It is `direct` if each of those that is allowed has an allowing role with `direct`; otherwise, or if none is allowed, `review`.
4. `onViolation` is `review` if any role gives `review` (Q2).

`admin` gets `yes` everywhere, `publish: direct`, and `decidedBy` `{ role: 'admin', selector: '**' }`.

**`permissionMap`** returns one entry for the file, then one per distinct chain in document order. Each entry is the `permissionsAt` answer for that part.

**From a DOM element to its parts (dev server, `sourceEditing: true`):**

- `injectDevMarkers` carries the chain down as it walks and writes `jay-dev-policy` on every element inside a part, starting from a name on `<body>` itself. The value is the chain, outermost first, each name URL-encoded and joined with spaces, e.g. `legal legal-contact`. Encoding also keeps a `{` from being read as a binding, as `jay-dev-region-props` does.
- It does not stamp `<jay:…>` tags, which would turn the attribute into a component prop. Their children carry the region's name instead, so `assign-coordinates.ts` needs no change.
- The inspector returns the decoded chain as `node.policy: string[]`, from the element that also supplies `node.lines`. Generated content without markers therefore gets the chain of its enclosing binding. Outside any part it is `[]`.

```mermaid
sequenceDiagram
  participant E as Editor
  participant P as Page (iframe)
  participant S as Editor server
  E->>P: jay:inspectPoint
  P->>E: jay:inspectResult { file, node.policy }
  E->>S: file, node.policy, roles
  S->>E: permissionsAt(policy, roles, file, node.policy)
```

**Boxes of all parts, for a tint:**

```ts
// parent → iframe
{ type: 'jay:inspectParts', requestId }

// iframe → parent
{ type: 'jay:inspectPartsResult', requestId, file, route, routePattern,
  parts: Array<{ policy: string[]; rect: { x; y; width; height } }> }
```

- One entry per element with `jay-dev-policy` whose nearest stamped ancestor has another chain or none. A part repeated by `forEach` or by name gives several entries; a region with several root elements gives one per root.
- "Nearest stamped ancestor", not "parent": the wrapper around a region is not stamped, and comparing with it would list the same part twice.
- `rect` is in iframe viewport pixels, like `node.rect`. Elements without a size are left out.
- Entries are in document order, so an inner part comes after the part around it and is drawn on top.
- The list is a snapshot. The editor asks again after scroll, resize or reload.

The editor calls `permissionMap` once for `file`, tints the whole page with the entry whose `parts` is empty, and draws each box with the entry whose `parts` equals its `policy`. It never reads the iframe's DOM.

### 5. Attribution fix in the classifier (Q1)

`classifyJayHtmlFile` compares part by part, using `parts.ts`:

- A part's signature starts at its own tag and stops at nested parts that exist in both versions, leaving a placeholder. Moving or removing a nested part is still a `design` change in its parent.
- A group's signature covers all elements with the same chain, in order. `lines` points at the first one that differs.

**Rights come from the baseline's chain,** so a candidate cannot escape a lock by editing markers:

- Added marker: ignored in chains; it is a `policy` change. An edit inside it is judged by the baseline parts around it.
- Removed outer marker: also a `policy` change. A nested part that still exists keeps its baseline chain, so it is still locked.
- Nested part moved out of its parent: a removal and an insertion (DL#231 §6.1), judged under both chains. Moving text out of `legal` and editing it there is still a violation of `legal`.

To compare, both versions use only names present in both. To judge, each change uses the full baseline chains of its group; if there are several, one change each.

The DL#233 verifiers must use the same scope. Traced through current code:

- `findMarkedSubtree` returns the first element with the name (`regions.ts:52` ✅ read). For an edit in the second one it would compare two identical subtrees and pass.
- `designDiff` lists only descendants (`collectElements`, `regions.ts:87` ✅ read). A class edit on the marked element's own tag would look like no change and pass.
- `verifySync` compares region bodies, not the region tag (`verify.ts:102` ✅ read). A changed prop on an unmodified region would count as a re-flatten and pass for any role.

So `designDiff` takes a part's elements, including its own tag, from **all** elements of the group. `verifySync` also requires the tag's attributes to be unchanged and checks every changed element. DL#233's rule stands: when in doubt, `review`.

### 6. Role names (`checkPolicy`)

An error for each role name that does not match, with the suggestion "Use lowercase letters, digits and hyphens, starting with a letter, at most 36 characters". Only `validate` checks this; `compare` does not refuse a policy that is already published.

### 7. `describeRole`

Groups the rules of the role's `**` selector by value, adds `publish`, then lists the other selectors as exceptions while they fit. What does not fit is counted: `, and 7 more`. It never cuts a selector in the middle. Nesting is not visible in the policy file, so the summary cannot say what a part inherits. `publish` is left out if nothing is allowed. An unknown role is a tool error.

### 8. Smoke-test demo (`examples/jay-stack/smoke-test`)

**`jay-policy.md`**, with one role per kind of policy:

```yaml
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
```

**`src/pages/policy/page.jay-html`**, with one element per case:

| Part            | Markup                                             | Shows                                                         |
| --------------- | -------------------------------------------------- | ------------------------------------------------------------- |
| none            | heading and intro text                             | the file's own rules                                          |
| `price`         | `<p>Price <span jay-policy="price">9</span></p>`   | two answers on one line                                       |
| `pricing-card`  | `<jay:card jay-policy="pricing-card" …>`           | a region: text yes, design no                                 |
| `legal`         | a `<section>`                                      | locked, `block`                                               |
| `legal-contact` | a `<p>` inside `legal`, with `content: yes`        | text open, design still locked                                |
| `legal-date`    | a `<p>` inside `legal`, no selector                | locked by inheritance                                         |
| `note`          | two separate `<p>` with the same name, no selector | repeated name; a marker without its own rules gets the file's |
| `item`          | a `forEach` `<li>`                                 | one box per record                                            |

**`public/what-is-this.html`** gains:

- `/policy` in the page list.
- A role picker with several choices, and the `describeRole` text of each role. Choosing `copywriter` and `stylist` together shows the union.
- For the element under the pointer: its parts, each rule with the role and selector that decided it, `publish` and `onViolation`.
- A "Show permissions" switch: boxes from `jay:inspectParts`, colored by `permissionMap` (editable, conditional, locked), requested again on resize, page load and role change.

The page is static and the queries run in Node, so a local plugin `src/plugins/policy-inspector` adds three `devOnly` actions: `policy.roles`, `policy.at` and `policy.map`. They call the public API and nothing else. For a local plugin the dev server loads `devOnly` handlers from a sibling `tools.ts` or `tools.js` (`action-discovery.ts:510-518` ✅ read). Use `tools.js`: production never registers a local plugin's actions (`route-manifest.ts:79` ✅ read), but its server build compiles every `.ts` under `src/plugins` (`server-code-build.ts:101` ✅ read), so a `tools.ts` would still end up in the bundle. A new endpoint inside `editing-policy` was rejected: it would accept roles from the browser in every project.

Two shortcuts are for the demo only, and the page says so: the roles come from the browser, and the policy is the working copy instead of the baseline. `policy.map` reads only `.jay-html` files inside the project.

## Examples

`describeRole` on `test/fixtures/compare/policies/main.md` (✅ prototype output, with its word "frozen" changed to "locked"):

```text
designer (139): content, design, css, create, policy: yes; code, dependencies, config, delete, rename: no; publish: direct; except jay-policy.md policy: no
client   (216): content: yes; design: design-system only; create: from template only; css, code, dependencies, config, delete, rename, policy: no; publish: review; except src/components/templates/** locked, src/pages/legal/** locked
admin     (28): full access; publish: direct
```

Union, where `writer` has `content: yes, publish: review` and `stylist` has `design: yes, publish: direct`:

| Change in one file | `writer`  | `stylist` | both                                               |
| ------------------ | --------- | --------- | -------------------------------------------------- |
| text only          | ✅ review | ❌        | ✅ review                                          |
| class only         | ❌        | ✅ direct | ✅ direct                                          |
| text and class     | ❌        | ❌        | ✅ review (the strictest of the changes, as today) |

```ts
// ✅ parse once, then ask per element
const policy = parsePolicy(baselinePolicyText); // e.g. git show <baselineRef>:jay-policy.md
const roles = ['client', 'designer'];
const file = 'src/pages/page.jay-html';

// <p>Price <span jay-policy="price">9</span></p>
permissionsAt(policy, roles, file); //          the <p>:    node.policy is []
permissionsAt(policy, roles, file, ['price']); // the <span>: node.policy is ['price']

// ❌ policy text from the working copy: a user could loosen their own rules
```

## Contract for consumers

- Calls with one string keep working, so callers can upgrade before passing sets. With Q1, results change only in the three cases under Problem and for nested parts, which now inherit.
- The policy always comes from the baseline.
- Pass `file` and `node.policy` from `jay:inspectResult` to `permissionsAt`. `node.lines` stays a reference for editing. The markers need `devServer.sourceEditing: true`, as the inspector already does.
- For a tint, combine `jay:inspectParts` (boxes) with `permissionMap` (rules) by part chain.
- The queries are advice for a UI. `compare` decides.
- `compare --role R… --json` keeps its output shape, plus `within` on changes in nested parts, and exit codes 0 / 10 / 11 / 1.
- Role names in a validated policy contain no commas.
- An existing policy with a name such as `Client_A` starts failing `validate` and must be renamed.
- `@jay-framework/editing-policy/api` is a Node entry (it loads `fs` and the compiler). A browser UI calls it through its server.

## Verification Criteria

1. Every existing golden in `test/fixtures/compare*/expected` is unchanged for one role, passed as `'x'` or `['x']`. (⚠️ assumed; none of those fixtures edits a nested part, a repeated name or a marked tag ✅ checked by diff.)
2. Fixtures, one per rule kind, for `permissionsAt` and `permissionMap`.
3. A two-role fixture where each role allows a different change: each role alone fails, the pair passes.
4. A role name outside the pattern fails `validate`; 36 characters passes and 37 fails.
5. `describeRole` is at most 450 characters on the largest fixture, a new policy with enough long selectors to overflow.
6. Adding a role never gives a stricter disposition, over all role subsets of the fixture policies.
7. Role order changes no disposition and no rule value.
8. Each `permissionMap` entry equals `permissionsAt` for its `parts`, and lists each chain once.
9. Queries and `compare` agree: for one edit per part in the fixtures, `compare` has a finding exactly when the rule is `no` (conditional values aside).
10. Each case in the Problem table, and each verifier case in Design §5, has a fixture. The verifier cases must not give `PUBLISH`.
11. Inspector, in the dev-server test page: a `<p>` and a marked `<span>` on one line report `[]` and `['price']`; an element in a marked region reports the region's part; a nested part reports the full chain; `jay-dev-policy` never appears without `sourceEditing`, and hydration has no mismatch.
12. `jay:inspectParts` on a page with a nested part, a `forEach` part, a repeated name and an unmarked region inside a part returns exactly the expected `policy` list in order, each with a non-empty box; a page without markers returns `[]`.
13. Smoke test in dev mode: `/policy` renders; `policy.at` and `policy.map` return the expected result for `client`, `copywriter`, `stylist` and `copywriter` + `stylist`; in a browser, `what-is-this.html` shows `price` on the `<span>`, no part on its `<p>`, and one box per part instance. The three actions answer 404 in production and their module is not in the server build, and `jay-stack validate` reports nothing for the new policy file.
14. Cascade fixtures: a nested part without a selector takes each rule, `publish` and `onViolation` from the part around it; its own selector overrides only the rules it sets; a glob `#inner` selector beats an exact `#outer` one; three levels deep; the same name under two parents gives two answers.
15. Lock evasion: adding a marker inside a locked part, removing the locked part's marker while editing a part inside it, and moving text out of a locked part and editing it all still give the locked part's violation.

## Scope Pre-mortem

| Not handled                                                                                  | Decision                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A region prop (`heading="…"`) is a `design` change; DL#231 §6.1 says `content` (✅ run)      | Defer. Classification, not attribution. Until then `content: yes` on a region covers its text, not its props                                                              |
| Deleting `jay-policy.md` is judged by `delete`, adding it by `create`, not `policy` (✅ run) | Defer to its own fix. Contradicts DL#231 TL;DR 4, but does not affect role sets                                                                                           |
| Content of a page that is new in the candidate                                               | `compare` judges only `create` (DL#231 §13). The queries report `content` / `design` anyway, so they can be stricter                                                      |
| Whether a specific `designSystemOnly` edit would pass                                        | Needs the edit. The query returns the conditional value; the pending-changes check runs `compare`                                                                         |
| Invalid markup                                                                               | An unclosed tag inside a region can hide its markers from the parser (✅ run with `<li>`). `compare` uses the same parser and reports missing markers as `policy` changes |
| A re-flattened region with a marked part inside                                              | The inner part is judged on its own (with what it inherits), so a re-flatten can still give a finding there, as today                                                     |
| Selecting a region as a whole when its only child is a part of its own                       | `node.policy` gives the child's part. `stack` frames carry no part name. Add it if an editor needs it                                                                     |
| Keeping the boxes current while the page scrolls or changes                                  | The editor asks again. No push message until one is needed                                                                                                                |
| Elements inside a headfull component                                                         | Markers are injected only into the page source (`dev-server.ts:1462`, `:1654` ✅ read), so these elements should fall under the enclosing part of the page (⚠️ not run)   |
| Mapping a user to roles                                                                      | The editor's server or the publish step (Q13)                                                                                                                             |

## Implementation Plan

Tests first in each phase.

1. **Attribution and cascade** (Q1, Q14): `lib/changes/parts.ts`, `lib/policy/selector.ts`, `lib/compare/resolve.ts`, `classify-jay-html.ts`, and the verifier scope in `lib/semantic/{regions,verify}.ts` in the same step.
2. **Role sets:** `lib/policy/roles.ts`, `compare.ts` (decide, verify and combine per change), `bin/compare.ts`, the report header.
3. **Queries:** `lib/permissions/permissions.ts` and exports from `lib/api.ts`. Inspector: `jay-dev-policy` in `compiler-jay-html/lib/jay-target/inject-dev-markers.ts`, `node.policy` and `jay:inspectParts` in `stack-server-build/lib/generate-client-script.ts`.
4. **`describeRole` and the role-name rule** in `check-policy.ts`, with `policies/invalid/bad-role-name.md`.
5. **Docs:** `agent-kit/devops/editing-policy.md` (repeated `--role`, union, cascade, role names, queries), marker nesting in `agent-kit/designer/editing-policy.md`, the role wording in `agent-kit/designer/handling-policy-feedback.md`, and `node.policy` / `jay:inspectParts` in stack-cli's `agent-kit-template/devops/source-editing.md`, including who supplies the roles (Q13).
6. **Smoke-test demo** (Design §8): policy file, `/policy` page, `policy-inspector` plugin, `what-is-this.html`, and tests in `test/smoke.test.ts`.

Inspector tests extend `inject-dev-markers.test.ts` and `dev-server/test/source-editing.test.ts`. The others live in `test/{parts,roles,permissions,describe-role}.test.ts` with inputs and expected JSON in `test/fixtures/permissions/` and `test/fixtures/compare-roles/`, compared with `toEqual`.

## Trade-offs

- **To know a nested part's rules you must know what is around it.** The policy file alone does not show it; `permissionMap` and the tint do. In return, a forgotten rule leaves a spot locked instead of open.
- **Union can publish what no single role could.** That is the intent: a user holding two roles has both sets of rights.
- **Asking by part needs a dev-server change,** small and dev-only. In return the answer is exact and the queries need no line lookup.
- **Fixing attribution widens the change** into the classifier and verifiers. The alternative is an editor and a publish gate that disagree.

## Implementation Results

All six phases are implemented (2026-12-24).

| Tests                                                           | Result                                    |
| --------------------------------------------------------------- | ----------------------------------------- |
| `editing-policy`                                                | 180/180                                   |
| `compiler-jay-html`                                             | 956 passed, 4 skipped, 1 expected failure |
| `stack-server-build`                                            | 70/70                                     |
| `dev-server` (new fixture `15a-source-editing-policy`)          | 968/968                                   |
| `stack-cli`                                                     | 365/365                                   |
| smoke test (dev, production, CDN, CLI)                          | 176/176                                   |
| type check of the changed packages; build and `validate-plugin` | pass                                      |

**Existing goldens (criterion 1):** one line changed, in `compare/expected/main.client.json`: the finding text now says "locked" instead of "frozen". Dispositions, rules and changes are the same.

### Deviations and additions

- **Wording:** findings and guides say "locked", not "frozen". A consumer that matches the message text must use `ruleId: edit:no` instead.
- **`within` is only on changes,** not on findings, as designed. A finding in a nested part names the inner part and the deciding selector, e.g. `#legal-contact` with selector `…#legal`.
- **A marked tag's own attributes** all count for `designSystemOnly`. For the elements inside a part only class and style count, as before (see below).
- **`describeRole`** writes `; and 1 exception` when not even one exception fits.
- **The sync check** compares every changed element of the group, so several regions with one name pass only if each of them equals its template.
- **The smoke test's JSON helper** took the first `{` of the output, which can be a log line. It now looks for a line with only `{`.
- **`agent-kit/` of the smoke test** is generated and tracked; it now lists the two new plugins.

### Found and not fixed here

- `designSystemOnly` passes when another attribute of an existing element changes, such as `href` (✅ run: `PUBLISH`). Older than this DL (`elementSig` in `regions.ts`), and it contradicts DL#233, which allows additions only.
- `jay-stack validate` warns that `jay-policy` on a region tag is an undeclared prop and suggests declaring it (✅ run). It is a marker (DL#231), so the advice is wrong. The `/policy` smoke page shows this warning.

### Claims falsified

- Verification criterion 1, "every existing golden is unchanged": false for the one message above.
- The other ⚠️ claim, that elements inside a headfull component fall under the enclosing part of the page, is still not run.

### Review fixes (2026-12-24)

These came from a code review of PR #277. Each fix has a test that fails on the code before it.

**One tree for the classifier and the verifiers.** Before, the classifier found parts in a raw `node-html-parser` parse of the whole document. The DL#233 verifiers found them again in the compiler's `<body>` (`partInstances`) and matched the two by chain key. Now:

- `parts.ts` `parseJayHtml` parses with the compiler's options (`blockTextElements: { script, noscript, style }`, ✅ `jay-html-parser.ts:1400`). The classifier uses it.
- Each content, design or CSS change carries the instances of its part group (`partEvidence(change)` in `classify-jay-html.ts`). This is a `WeakMap` beside the change, so `--json` output keeps its shape.
- The verifier uses that evidence. `partInstances` is gone. With no evidence the result is "not proven", never an empty diff. `parsePage` is still used for `template=` provenance (sync, from-template).
- Effect: a design change outside `<body>`, such as a class on `<html>`, used to give an empty diff in the compiler body. `designSystemOnly` passed it and it published. It now fails (fixture `compare-roles/outside-body`). The review's `<body jay-policy>` scenario did **not** reproduce: the chain filter fell back to the file group (fixture `body-marker` passes before and after).

**Attribution to removed markers, narrowed** (refines Design §5, "if there are several, one change each"). A group holding a marker that the candidate removed was judged under every full chain. So an edit outside `x` was also judged by `x`'s rules. Now each text, structure and CSS entry records the full chain it belongs to (`PartToken.owner`). For a group with several full chains, the entries are aligned by LCS:

- a removed or replaced entry counts for its own chain;
- a pure insertion counts for the chains on both sides of it (fixture `remove-marker-insert-between`);
- above 4M alignment cells, every chain counts.

An edit of what was inside `x` is still judged by `x` (`remove-marker-edit-inside`, BLOCK). An edit beside it is not (`remove-marker-edit-outside`, PUBLISH).

**Queries.**

- `editRulesFor('.jay-html')` now includes `policy`, because the classifier reports an added or removed marker as `policy`. `publish` counts it.
- One list of edit rules, `EDIT_RULES` in `schema.ts`, used by `permissions.ts` and `describe-role.ts`. `what-is-this.html` keeps its own copy, since it is a static page.
- The contract for `publish` and `onViolation` with conditional values is now written in the types and the devops guide:
  - `onViolation` covers `no` rules; a failed conditional value is always `review`.
  - `publish` is `review` when a role allows outright with `review` and another allows only conditionally with `direct`.
  - Neither answer can be exact without the edit. Tests in `permissions.test.ts` (`contract/`) pin both against `compare`.

**Inspector.**

- `jay-policy` is excluded from `jay-dev-region-props`, so a marker on `<jay:…>` is no longer reported as a prop.
- `jay:inspectParts` gives a part whose root has no box of its own (`display: contents`) the box around its children, instead of dropping it. It still leaves out parts with nothing drawn (`display: none`).

**`designSystemOnly` sees every attribute** (fixes "Found and not fixed here" above). `elementSig` keys an element on its tag and all its attributes (classes and inline styles still normalized), not only class and style. A changed `href` on an existing element is now a removed and an added element, so the check fails (fixture `compare-roles/existing-attribute`, REVIEW; PUBLISH before). Adding a bare element still passes (`added-element`, PUBLISH). The marked tag no longer needs its own signature in `partSignatures`.

**Smaller cleanups.**

- `tagSignature` in `parts.ts` replaces the copy in `regions.ts`.
- `sharedMarkerNames` takes the collected markers, so the classifier walks each document for markers once.
- `compareChains` sorts the chain arrays instead of parsing JSON keys.

**Not changed:**

- **`describeRole` with no `**` selector.** It says "…: no; except src/** …". That is accurate: outside the selectors nothing is allowed.
- **One box per root of a region with several roots.** This is as designed in §4.
- **`resolveRoles` called a second time by the CLI header.** It is cheap, and returning the roles would change the `--json` shape.

| Tests                | Result                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------- |
| `editing-policy`     | 197/197                                                                                |
| `compiler-jay-html`  | 957 passed, 4 skipped, 1 expected failure                                              |
| `stack-server-build` | 70/70                                                                                  |
| `dev-server`         | 967/968; `route-rescan` failed once in the full run, then passed 9/9 three times alone |
| smoke test           | 176/176                                                                                |

⚠️ **Correction (Design §4, step 3):** "`content` / `design` / `css` for `.jay-html`" left out `policy`, which the classifier emits for marker changes. It is now `content`, `design`, `css` and `policy`.

**Claims falsified:**

- Design §4 step 3, corrected above.
- Design §5, "if there are several, one change each": this judged edits beside a removed marker under that marker's rules. It is now narrowed as described above.

↩️ Reversed by DL#291: §1, `Rule` has six values. §4 step 3, a `.css` file asks for `design`, and every file that is not a page, a stylesheet or an asset asks for `code`. `permissionsAt` also returns `edits`, and has a browser entry, `@jay-framework/editing-policy/permissions`.
