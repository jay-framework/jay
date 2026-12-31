# Design Log #291 — Editing policy: a smaller rule vocabulary

**Status:** [Implemented] — approved by the owner 2026-12-28; see Implementation Results at the end
**Presentation:** [291 - editing policy presentation.pdf](./291%20-%20editing%20policy%20presentation.pdf), an introduction with examples; this log is the source of truth
**Package:** `packages/plugins/editing-policy` (`@jay-framework/editing-policy`), plus the smoke-test example
**Changes:** DL#231 §6.1 (rules table), §6.3 (classifier), closes §13 deviation 4; DL#285 §1 (`Rule`), §4 step 3 (`publish`), §2 (resolving `content`; where a CSS change is judged), and which marker changes are detected and allowed

## Decisions for the Implementer (TL;DR)

Decided by the owner:

1. **`rename` is removed.** A moved page is judged as `delete` at the old place plus `create` at the new one, each with the selectors that match there. The report still shows one change, "moved X → Y"; its findings come from both sides.
2. **`dependencies` and `config` are merged into `code`, and `css` into `design`** (Q13). Finer cases use selectors.
3. **`policy` stays separate, and is the strongest permission.** A role that has it may add, move and remove any marker its selector covers, also one that restricts the role itself (Q15).
4. **`create` and `delete` keep their names and govern pages only.** A page is a folder with `page.jay-html`. `create: from-template` applies to pages.
5. **Any other file that is added, deleted or moved is judged by the rule for its file type**, instead of `create` / `delete`: `code` for source, contracts, `package.json`, lockfiles and config; `design` for `.css` and for a component's `.jay-html`. A move is judged on both paths.
6. **A page's own `page.ts` is judged by `code`**, also when it is created or deleted together with its page.
7. **`version` stays `1`.** Only the examples in this repo use a policy, so they are updated in the same change (Q1).
8. **`design: yes` includes `content`** (Q11), **and `design` covers CSS only in the area it is granted on** (Q12). On a page that is the page's own `<style>`; on a section it is only CSS scoped to that section. A `.css` file needs `design` at its own path, so a grant on a page folder doesn't open a shared stylesheet, but a grant on `**` does.
9. **Adding, removing or moving a marked section needs `policy`**, also when other elements carry the same name (Q2). **Inside a marked part where the role has `design: yes`, `design` is enough** for the marked children (Q9). So a designer can do anything inside such a section, but can't remove or move the section itself.
10. **`delete` on a page is enough to delete or move it, also when it has locked parts**, such as a locked footer (Q8, changed 2026-12-28). To protect a page, use `delete: no` or `edit: no` on the page itself. In a component's `.jay-html`, which needs only `design`, a locked part still prevents deleting or moving the file.
11. **`design` as a stand-in for `policy` can't lift a restriction or grant the role a right** (Q10).
12. **`src`, `srcset`, `alt` and `poster` of images, video and audio are `content`** (Q14). **So are text color and font, if the value is a design token** (Q17), **adding or removing content tags** such as `<strong>`, `<li>` or `<p>`, **and the `href` of a link** (Q18).
13. **`design: designSystemOnly` lets a role compose design-system regions, with the markup and CSS they bring** (Q16). Region CSS is allowed only as an exact copy of its template's CSS, scoped to the region. Any other CSS change is not.
14. **`designSystemOnly` no longer accepts an added `iframe`, `object`, `embed`, `script` or `link` element**, unless it is part of a region's template or the region's import (Q16).

Decisions 5 and 6 first reached this log through another session (2026-12-27) and were then confirmed by the owner, as were 4 and 8–14.

The vocabulary is then: kinds `content`, `design`, `code`, `create`, `delete`, `policy`; modifiers `edit: no`, `publish`, `onViolation`, `overrideRoute`.

Proposed here:

15. **No automatic mapping.** `validate` reports each removed rule as an error that names its replacement. `compare` and the queries get no special handling for old policies.
16. **A move publishes directly only if both sides do** (Design §2).

Easy to miss:

17. **Images and media must leave move detection.** Today a moved image is a `rename`, although adding or deleting one is not governed.
18. **`code` becomes the default for every file type the engine doesn't know**, including `DESIGN.md`, `public/*.html` and markdown content.
19. **An explicit `content: no` still wins** over `design: yes` from the same selector or one further out (Design §3).
20. **CSS is judged by the parts it reaches, not by where the `<style>` stands** (Design §3).
21. **Markers must be counted, not looked up by name.** Today a marker change is seen only when a name appears in the file for the first time or disappears from it (Design §4).
22. **`delete: no` no longer protects files that are not pages.** A role with `design: yes` can delete a component's `.jay-html`, unless it contains a locked part.
23. **The `designSystemOnly` check needs its own path for CSS.** Today it looks only at elements. For a part where only CSS changed it finds nothing wrong, so once `css` is judged by `design` it would allow any CSS (`verify.ts:37`, `compare.ts:304-321` ✅ read).
24. **`override` marks must not count as proof.** Today `override="class"` on an element in a marked region lets a restyle through as a `sync`, even for a role with `design: no` (✅ run: `PUBLISH`). `diffCss` skips `jay:override` in the same way, and doesn't see `@import` or `@font-face` at all (both ✅ run).

Added 2026-12-28:

25. **Decided by the owner: one library computes the effective permissions** from the policy file, the user's roles and the marks around an element. The `what-is-this.html` page and AIditor both use it (Q19, Design §10).
26. **It is the existing `permissionsAt`, in a new entry `@jay-framework/editing-policy/permissions` that also runs in a browser** (Design §10).
27. **Accepted: it returns `edits`, one result per kind of edit** (`publish`, `review` or `denied`), so an editor can show on an element what the user may do and what happens next (Q20, Design §10). This replaces the `actions` field of the approved version.

**For the reviewer:** points 15, 16 and 26 were accepted with the DL. Point 27 is open.

## Background

DL#231 defined ten rules that allow or deny a kind of change. DL#285 added role sets, inheritance between `jay-policy` parts, and queries that report each rule to an editor. Every rule is therefore a line in each policy, each query result and each permissions panel.

## Problem

- **`rename` is checked on the new path only** (`classify.ts:165-170`, `compare.ts:214-219` ✅ read). With `rename: yes` on `**` and `edit: no` on `src/pages/legal/**`, moving a page out of `legal` gives `PUBLISH` (✅ run). Deleting it and writing a different page elsewhere gives `BLOCK` (✅ run). So a rename escapes a lock that a delete respects.
- **`rename` adds nothing the other two don't cover.** A role with `create` and `delete` but no `rename` is stopped only while the detector sees a similar file; a rewritten page passes (✅ run).
- **`create: yes` admits code.** An added file yields only `create` (DL#231 §13, deviation 4). A role with `create: yes, code: no`, like the example designer, can add a `package.json` with a `postinstall` script, a lockfile, `.yarnrc.yml` or a `.ts` file, and the result is `PUBLISH` (✅ run).
- **`policy` misses markers with a repeated name.** Removing one of two elements with the same name, stripping the marker from one of them, or putting an existing name on another element gives only `content` / `design` changes (✅ run). So a role without `policy` can put a more permissive name on an element, and has that name's rights there after the next publish. DL#231 says every marker change needs `policy`.
- **`create` and `delete` don't govern sections**, although DL#231 says so (✅ run).
- **Section CSS is judged in the wrong place.** A rule in `@scope (.hero)` in the page's `<head>` is a `css` change of the whole file, so someone with rights only on `hero` can't edit it. A `<style>` with page-wide rules inside `hero` is a `css` change of `hero`, so they can restyle the whole page (both ✅ run).
- **`dependencies`, `config` and `code` are one trust level split in three.** Every example policy gives them the same value.
- **`designSystemOnly` doesn't let a client add a real region.** Only an empty `<jay:card>` passes. With its flattened markup it goes to review because of the class names, and its CSS is a `css` change the client has no rule for (✅ run). So the role can't do what the value is for.
- **`css` and `design` are one permission split in two.** Someone with only `css` can write a rule but not add the class that applies it, because `class` is `design` (✅ run). In the example policies `css` is `yes` exactly where `design` is `yes`.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                              | Role here                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `detectRenames` (`classify.ts:128` ✅)                                                 | Kept, renamed to `detectMoves`. It pairs removed and added files: same content, or at least 60% of lines in common                                                                                  |
| `judgeChange` (`compare.ts:209` ✅)                                                    | Unchanged. It judges one change for all roles, including DL#233 verification. A move calls it twice                                                                                                 |
| `resolveRule`, `selectorDepth` (`resolve.ts:111`, `selector.ts:68` ✅)                 | Unchanged. They need only a path and a part chain, so either end of a move can be resolved                                                                                                          |
| Selector specificity (`selector.ts:85` ✅)                                             | Replaces the finer rules: `package.json` beats `**`                                                                                                                                                 |
| `permissionsAt`, `permissionMap`, `describeRole` (DL#285, `lib/permissions/` ✅)       | Already compute effective permissions with the resolver of `compare`. Only reachable through `./api`, which doesn't load in a browser (✅ run). Get their own entry (Design §10)                    |
| `editRulesFor` (`classify.ts:73` ✅)                                                   | File type → rules, for the queries' `publish`. Gets shorter; the same mapping now also decides added, deleted and moved files                                                                       |
| `checkPolicy` (`check-policy.ts:28` ✅)                                                | Already rejects unknown rules. Gets replacement hints for the removed ones                                                                                                                          |
| DL#285 §5, a nested part moved out of its parent                                       | Unchanged: judged at the old and the new chain, as `content` / `design`                                                                                                                             |
| `collectMarkers` (`parts.ts` ✅)                                                       | Lists every marker with the parts around it. Enough to count markers per name and chain                                                                                                             |
| `changedOwners` (`classify-jay-html.ts` ✅)                                            | Unchanged for text and structure. Not used to detect added, removed or moved sections; CSS changes are found by reach instead (Design §3)                                                           |
| `@scope (.<ref>)` in the page's `<style>` (DL#196, DL#206 ♻️; `materialise.ts:238` ✅) | The existing way to limit CSS to a region. Reused to decide which part a rule belongs to                                                                                                            |
| `verifyFromTemplate` (`verify.ts:62` ✅)                                               | Unchanged: it checks a whole page, and `create` is only for pages                                                                                                                                   |
| `materialise` (`compiler-inline-composition` ✅), `scope-css.ts` (`stack-cli` ✅)      | How region CSS gets into a page, and the helpers `sync` and `validate` use to split and compare `@scope` blocks. The helpers move to `compiler-inline-composition`, so that the plugin can use them |

**Null hypothesis.** Could we keep the rules and only make `rename` check both paths? That fixes the lock escape, but leaves a rule that means "`delete` there and `create` here" and can contradict both.

## Questions and Answers

### For the owner

- **Q1. Should `version` change?**
  **A. (owner, 2026-12-27) No.** There are no users of the policy file except the examples, so the vocabulary can change without a new version. The first proposal was `version: 2`, because two kinds of policy change meaning without using a removed name: `code: yes` alone starts to allow dependency and config changes, and `create: yes, delete: yes` alone starts to allow moves (today both are denied as unset, ✅ run). With no such policies in use, this is accepted.
  Revisit if: the vocabulary changes again once projects outside this repo have policies.

- **Q2. Which rule governs adding and removing marked sections?**
  First answer (relayed from another session, 2026-12-27): `create` / `delete`, including `from-template`.
  **A. (owner, 2026-12-27, replaces it) `policy`, for any marker added, removed or moved.** Reasons:
  - The code already does this when the name is unique in the file (✅ run), so it closes a gap instead of adding a mechanism.
  - `delete: no` on `**` is meant for pages. It would also stop a designer from removing any marked element, even one marked only to open its text.
  - There is no need to tell a removed section from a removed marker.
  - "Restyle but don't remove" is `design: yes, policy: no` on a top-level section.
  - Moving a section is included: a designer can't move or remove a section they have `design` on.
  - Given up: `create: from-template` for sections.
- **Q3. Should a new code file also need `code`?**
  **A. (owner, 2026-12-27) It needs `code` instead of `create`.** `create` and `delete` are about pages; every other file follows its file type. Accepted consequences:
  - A designer can create a markup-only page, but not one with a `page.ts` or a contract. Deleting a page that has `page.ts` also needs `code`.
  - A designer can create a component that is only a `.jay-html` (`design`), but not one with a `.ts` or contract.
  - Moving a service file needs `code` on both paths.
- **Q8. Does deleting a file respect locked parts inside it?**
  Today it doesn't: with `delete: yes`, a page with a part locked by `edit: no` can be deleted (✅ run). Decision 5 makes this matter more, since a component's `.jay-html` now needs only `design`.
  First answer (owner, 2026-12-27): yes, for every `.jay-html`.
  **A. (owner, 2026-12-28) Not for a page.** A page with a locked footer must still be deletable. The lock says the footer can't change while the page exists; whether the page exists is what `delete` answers. So:
  - A deleted page is judged at its own path only, by `delete`. The marked parts inside it need neither `policy` nor `edit`. `edit: no` or `delete: no` on the page's path still stops it.
  - A moved page follows, because a move is `delete` plus `create`. The parts move along, and an edit to a locked one during the move is still a violation (§7).
  - A component's `.jay-html` keeps the first answer: it is judged at its own place and at each marked part inside it, by `design`. There is no `delete` permission for it, and `design` alone must not lift a lock. `partChains` (`parts.ts:81` ✅) lists the parts.
  - Parts inside a file that stays are covered by Q2: their markers disappear.
- **Q9. May a designer add marked sections inside a section they own?**
  **A. (owner, 2026-12-27) Yes.** Without `policy` you can't add or remove `jay-policy`, but with `design` on a section you can add or remove marked children in it, with their CSS and content.
  - **"Inside a section" means inside a marked part** (confirmed). `design: yes` for the whole file doesn't count for top-level sections; otherwise any role with `design` could remove every marker, and Q2 would have no effect. A part that inherits `design: yes` from the file does count.
  - The children can be marked for other people, with a name for which the policy gives them `content`.
  - `designSystemOnly` is not enough.
- **Q10. Can the exception be used to escape a rule?**
  Without a limit, yes. In `hero` with `design: yes`, a child `price` with `content: no` could be removed and added again unmarked with another price. Or a child could be added under a name for which the policy allows the role more than `hero` does.
  **A. (owner, 2026-12-27) Limit it.** `design` is enough only if the policy's own selectors for the child's name (`…#price`) don't
  - deny or restrict anything for this role, when the marker is removed;
  - allow this role anything the part around it doesn't, when the marker is added.

  Otherwise `policy` is needed. Rights the name gives to _other_ roles don't matter: a designer can add a child marked `editable-text` so that a client can edit its text.

- **Q11. Does `design` include text and CSS?**
  **A. (owner, 2026-12-27) Yes, with CSS limited by Q12.** A designer needs both to create a design. `content` is for more restricted roles (`css` was too, until Q13 merged it). An earlier version of Q9 let `design` cover only the text and CSS of children being added or removed; that needed an unproven way to separate them from other edits, which is no longer necessary.
  `designSystemOnly` does not include them: it is itself a restriction, and the example client gets `content` separately.

- **Q12. How far does the CSS included in `design` go?**
  **A. (owner, 2026-12-27) Only as far as the grant.** `design` on a page covers CSS in that page only. `design` on a section covers only CSS scoped to that section. This narrows the first answer to Q11, which also opened `.css` files.
  With `css` merged into `design` (Q13), a `.css` file is judged by `design` at the file's own path. That keeps this answer: `src/pages/offers/**` covers `page.css` in that folder, not `src/styles/theme.css`.

- **Q13. Is `css` needed as a separate rule?**
  The question started as "may a role with `css` change classes?". The first answer was yes, which moved `class` from `design` to `css` and made the two rules overlap even more.
  **A. (owner, 2026-12-27, replaces it) No, merge it with `design`**, and reintroduce what is needed later. Classes and inline `style` stay `design`, as today.
  Given up: a role that may write CSS but not change markup, and the reverse. Shared stylesheets can still be closed with a selector (Design §5).
  Revisit if: a real role needs to restyle a page without being able to change its elements.
- **Q14. Are an image's `src` and `alt` content?**
  Today they are `design`, like every attribute (✅ run). So someone who may edit a page's text can't replace a photo or fix its alt text.
  **A. (owner, 2026-12-27) Yes, and the same for video**: `src`, `srcset`, `alt` and `poster` on `img`, `source`, `video` and `audio`. Not `src` on `iframe` or `script`, which load code. All other attributes stay `design`, including `placeholder`, `aria-label` and region props such as `heading="…"`.
- **Q15. May a role with `policy` remove a marker that restricts it?**
  For example `#price` with `content: no`: the role removes the marker, and after that publish it can edit the price.
  **A. (owner, 2026-12-27) Yes.** `policy` is the strongest permission; who has it may do everything under its selector, a path or a section. So Q10's limit applies only to `design` standing in for `policy`.
  Confirmed by the owner: this is about markers. `policy: yes` doesn't switch on the other rules, so the example designer (`code: no, policy: yes`) still can't change code. A nearer `policy: no` or `edit: no` also still wins, as for every rule.
- **Q16. Does `designSystemOnly` allow CSS?**
  An earlier version of this log said it never does.
  **A. (owner, 2026-12-27) Yes, the CSS of regions.** The value means adding HTML and CSS from regions, and composing regions into sections and pages. So CSS is added, restricted to the regions.
  - "From a region" can be proven: `jay-stack sync` copies the template's markup and CSS as they are, and wraps the CSS in `@scope (.<ref>)` (`materialise.ts` ✅ read and run).
  - Restyling a region after adding it still needs `design: yes`.
  - DL#233 also allows plain added elements without classes, such as a wrapper `<div>`, with inline styles from the design tokens. That stays, but not for elements that load something, unless a region's template has them (confirmed); an added `<iframe>` to any address passes today (✅ run).
- **Q17. Does `content` allow setting a design token directly, such as a font or color?**
  Today no. Setting `style="color: …"` on existing text is a `design` change, also with a token value, and so is wrapping a word in a colored `<span>` or in `<strong>`. With `designSystemOnly` as well, the wrapped word passes, but the color on the existing element doesn't (all ✅ run).
  **A. (owner, 2026-12-27) Yes, within these limits:**
  - **What:** inline `color`, `font-family`, `font-size`, `font-weight`, `line-height` and `letter-spacing` on an element that has text, when the value is a design token, or when such a style is removed.
  - **Not:** classes, spacing, backgrounds, borders, or any value that is not a token. These stay `design`.
  - **An explicit `design: no` still wins**, from the same selector or a nearer one. So "edit the text of this card, but not its look" stays possible. If `design` is unset, tokens are allowed.
  - **Without a `DESIGN.md`** nothing can be proven, and the change is judged by `design`.
  - **A value or a `var(--x)` are both fine.** The design-system validator already resolves variables to their values and matches those with `DESIGN.md` (`css-cascade.ts:118` ✅ read). The policy check has to do the same: today it passes the raw value to `matchColor`, which accepts every `var(…)` (`verify.ts:20`, `token-matcher.ts:106` ✅ read).
  - **What can't be resolved is not a token:** an undefined variable, or a color the matcher can't parse, such as `red`. The validator lets both pass, which is right for a warning but not for a permission. The same holds for `designSystemOnly`.
- **Q18. Which elements may `content` add and remove?**
  **A. (owner, 2026-12-27) The content tags**, with `<strong>`, `<em>`, and `<span>` for a color or font.
  The list exists: `CONTENT_TAGS` (`stack-cli/lib/validate.ts:1409` ✅ read, DL#200), 68 tags: inline text, links, images and media, lists, tables, paragraphs and headings. `validate` uses it to tell content from a new design. One list for both keeps them in agreement, so it moves to `compiler-inline-composition`.
  - Adding, removing or moving such an element is `content`. Any other element (`div`, `section`, `form`, a region) is `design`.
  - An added element may have only the media attributes of Q14, `href`, table attributes such as `colspan`, `title`, `lang`, and the token styles of Q17. With `class`, `ref`, `if`, `forEach`, an event handler or anything else, it is `design`.
  - Removing or moving an element that has a `ref`, `if` or `forEach` is `design`, because code depends on it.
  - An element with `jay-policy` also needs `policy`, as for every marker.
  - An explicit `design: no` stops this too. Editing the text and images that are there stays possible.
  - **`href` of an existing `<a>` is `content` too** (owner, 2026-12-27). A role that can add and remove links can already replace one. The policy doesn't look at the address: `validate` already reports a static `javascript:`, `vbscript:` or `data:text/html` address as an error, `JAVASCRIPT-URL` (`stack-cli/lib/validate-html-safety.ts:79` ✅ read), for every role.

- **Q19. How do the inspector page and AIditor learn what a user may do?**
  **A. (owner, 2026-12-28) From one library**, given the user's roles, the policies matched on the element, and the policy file. It computes the effective permissions, and both use it.
  DL#285's `permissionsAt` already has this shape, so it is extended and not replaced (Design §10). It needs one more input, the element's `file`, because selectors match on the path.

- **Q20. What does an editor have to show on an element?**
  The owner named content, and design from the design system or free, each with publish or review. Found in addition:
  - **Not allowed**, and what a try leads to: an admin's review, or a block (`onViolation`).
  - **Text styles from tokens, and content tags** (Q17, Q18). Usually the same as content, but off where `design` is explicitly `no`.
  - **The section itself:** add, move or remove it (`policy`, or the exception in §4).
  - **Bound text.** It comes from data, so the page's policy doesn't decide on the value. The inspector already reports it (`contentFromBinding`).

  Pages, `page.ts` and shared stylesheets are not about one element, so they don't belong on hover.
  **A. (owner, 2026-12-28)** The library returns one result for each of these edits (Design §10). How an editor draws them is up to the editor.

### Answered by the code

- **Q4. Can the two sides of a move be allowed by different roles?** Yes. DL#285 lets each change pass through a different role. Requiring one role for both sides would only make a detected move stricter than an undetected one.
- **Q5. Does it matter which files the detector pairs?** Not for the two sides of a move: the same paths are judged however they are paired. Pairing only adds findings, for edits made to the file while moving it.
- **Q6. What happens to edits made during a move?** As today: they are extra changes, judged at the new place. If the new path is already judged by the same rule (a moved and edited `.ts` file), the edit gives no second change.
- **Q7. Is a page folder one move?** No. Each file is one change, as today (✅ run: a folder with three files gives three). `page.jay-html` needs `delete` and `create`, and `page.ts` needs `code` on both paths.

## Design

### 1. Decisions and their reasoning

**`rename` → `delete` + `create`.** A page's route is its folder path, so moving it deletes one route and creates another. File systems and SharePoint work this way, and content CMSs (WordPress, Contentful, Strapi) have no rename permission (owner's input, ⚠️ not checked here). In every example policy `rename` had the same value as `delete`. Judging both ends also checks both selectors: leaving `src/pages/legal/**` needs `delete` there, entering a locked area needs `create` there. The example roles keep their results for a page move:

| Role      | `create`      | `delete` | Can move a page |
| --------- | ------------- | -------- | --------------- |
| developer | yes           | yes      | yes             |
| designer  | yes           | no       | no              |
| client    | from-template | no       | no              |

**`dependencies` + `config` → `code`.** All three let the holder run code on the build machine and in production: packages run install scripts and are bundled, and scripts and plugin config execute.

**`css` → `design`.** Both decide how a page looks, and neither is useful alone: a rule needs a class on an element, and a new element needs styles.

**`policy` stays separate.** It is the permission to change permissions. It is off for every role but `admin` unless granted, and it differs from `code` in the designer example (`code: no, policy: yes`).

**`create` and `delete` are about pages.** They answer "may this role change which pages exist?". Whether a role may bring in code, CSS or markup is already answered by `code` and `design`, so using them for all other files removes the overlap that let `create: yes` admit code. The names stay (owner's decision).

New rules table, replacing the one in DL#231 §6.1:

| Rule            | Values                      | Governs                                                                                                                                                                                                                                               |
| --------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content`       | yes / no                    | Text in `.jay-html`; `src`, `srcset`, `alt`, `poster` of images and media (Q14); text color and font from the design tokens (Q17); adding and removing content tags, and `href` of links (Q18). Included in `design: yes`                             |
| `design`        | yes / no / designSystemOnly | Structure and all other attributes in `.jay-html`, with `class` and inline `style`; `<style>`, for the parts it reaches (§3); `.css` files; adding, deleting or moving a `.css` file or a `.jay-html` that is not a page. `yes` also allows `content` |
| `code`          | yes / no                    | **Every other file**, whether edited, added, deleted or moved: source (also `page.ts`), contracts, `package.json`, lockfiles, project and plugin config, env files                                                                                    |
| `create`        | yes / no / from-template    | Adding pages; the new place of a moved one                                                                                                                                                                                                            |
| `delete`        | yes / no                    | Removing pages; the old place of a moved one                                                                                                                                                                                                          |
| `policy`        | yes / no                    | Adding, removing or moving `jay-policy` elements (with the exception in §4), and any change to `jay-policy.md`                                                                                                                                        |
| `edit`          | no                          | Locks the selector                                                                                                                                                                                                                                    |
| `publish`       | direct / review             | Whether an allowed change needs admin review                                                                                                                                                                                                          |
| `onViolation`   | review / block              | What a violation leads to                                                                                                                                                                                                                             |
| `overrideRoute` | any / from-template / no    | Page folders that override a plugin route (still not enforced, DL#285 Q8)                                                                                                                                                                             |

Images and media stay ungoverned.

**What counts as a page:** a file `page.jay-html` in `src/pages` or a folder below it. The engine reads no project config, and `checkPolicy` already assumes `src/pages` (`check-policy.ts:143` ✅). A page variant (`page.b.jay-html`, DL#278) is not a route, so it is judged by `design`.

| Added, deleted or moved                                                 | Rule                |
| ----------------------------------------------------------------------- | ------------------- |
| `src/pages/offers/page.jay-html`                                        | `create` / `delete` |
| `src/pages/offers/page.ts`, `page.jay-contract`                         | `code`              |
| `src/pages/offers/page.css`                                             | `design`            |
| `src/pages/offers/page.b.jay-html`, `src/components/card/card.jay-html` | `design`            |
| `src/components/card/card.ts`, `package.json`, `.env`                   | `code`              |
| `jay-policy.md`                                                         | `policy`            |
| images and media                                                        | none                |

### 2. Added, deleted and moved files

An added or deleted file gets the kind from the table above, with the summary "added …" or "deleted …". The classifier emits one change per moved file:

```ts
{ kind: 'move', path: 'src/pages/b/page.jay-html', fromPath: 'src/pages/a/page.jay-html',
  summary: 'moved src/pages/a/page.jay-html → src/pages/b/page.jay-html' }
```

`compare` expands it just before judging:

```ts
/** What a change is judged as. A move is a removal at the old place and an addition at the new one. */
function judgedAs(change: Change): Change[] {
  // a component's deleted or moved-away .jay-html is also judged at each part inside it (§7), not shown here
  if (change.kind !== 'move') return [change];
  const { path, fromPath, summary } = change;
  return [
    { kind: fileKind(fromPath!, 'delete'), path: fromPath!, summary }, // 'delete' for a page, else by file type
    { kind: fileKind(path, 'create'), path, summary },
  ];
}
```

One move, traced through `comparePolicy`:

1. `classifyChanges` returns the `move` (`classify.ts:165` ✅). `result.changes` keeps it as one entry.
2. The loop at `compare.ts:162` ✅ iterates over `judgedAs(change)` and calls `judgeChange` for each side.
3. `decide` (`resolve.ts:150` ✅) picks the rule from `kind` and matches selectors by `path`, so each side gets its own selectors, `edit: no` and `onViolation`. `ruleForKind` gets shorter: every kind is now the name of its rule, except `css` (→ `design`), `sync` and `move`.
4. `publish` resolves on the same path (`compare.ts:218` ✅). A side that is allowed but not direct sets `publishReview` (`compare.ts:170` ✅). So **a move is direct only if both sides are**, and `review` on either side sends it to review.
5. For `create: from-template` the verifier reads the candidate page at the new path (`compare.ts:325` ✅). A client with `delete: yes` can then move only pages built from a template. A new component under `design: designSystemOnly` has no earlier version to compare with, so nothing is proven and it goes to review.
6. `makeFinding` uses the side's path, so a finding on the `delete` side points at the old path.

| Old path (a page)     | New path              | Result                                   |
| --------------------- | --------------------- | ---------------------------------------- |
| `delete: yes`, direct | `create: yes`, direct | `PUBLISH`                                |
| `delete: yes`, direct | `create: yes`, review | `REVIEW`                                 |
| `delete: no`          | `create: yes`         | one finding, `delete:no` on the old path |
| `edit: no`, block     | `create: no`          | `BLOCK`, two findings                    |

**Message.** A finding from a move names both paths, because one side alone reads as if the user deleted a page: "moving X → Y deletes X, which is not allowed (rule delete:no)", or "… creates Y, …". The `edit:no` and `:unset` texts get the same prefix.

**Images and media.** They are filtered out before detection. Added and deleted ones already give no change; now moved ones don't either. Moving an image with `rename: no` gives `REVIEW` today (✅ run). This also stops the detector from reading binary files as text.

### 3. `design` includes `content` and CSS

When `content` is resolved for a `.jay-html`, a selector with `design: yes` takes part as if it also said `content: yes`. `resolveGoverningRule` (`resolve.ts` ✅) already does this for `edit: no`, so the cascade doesn't change: nearest part, then specificity, then the stricter value.

| Selectors                                  | Text          | Why                                                     |
| ------------------------------------------ | ------------- | ------------------------------------------------------- |
| `**` `design: yes`                         | ✅            | included                                                |
| `**` `design: yes, content: no`            | ❌            | same selector, the stricter value wins                  |
| `**` `content: no`; `#hero` `design: yes`  | ✅ in `hero`  | the nearer selector wins                                |
| `**` `design: yes`; `#price` `content: no` | ❌ in `price` | the nearer selector wins                                |
| `**` `design: yes`; `#card` `design: no`   | ✅ in `card`  | `design: no` denies design only; use `edit: no` to lock |
| `**` `design: designSystemOnly`            | ❌            | not included                                            |

**CSS is judged by `design`.** The change keeps its own kind, `css`, so a report still says that CSS changed; `ruleForKind` maps it to `design`. For a `.css` file the selectors match its own path.

**What `designSystemOnly` allows.** A region counts as coming from the design system if its import has `template=`. The template is read from the candidate; a change to the template file is judged as its own change.

| Added in a part with `designSystemOnly` | Allowed if                                                                                                                                                                                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A region's markup                       | its elements and attributes equal the template's, without text, the media attributes of Q14 and `href`, which are `content`. The region's own props are free. Nested regions are each compared with their own template                         |
| An `@scope` block                       | every class in its list is the `ref` of a region from the same template and matches no other element, its body equals that template's CSS after whitespace is normalized, and its `to (…)` lists the direct child regions, as `sync` writes it |
| The region's import in `<head>`         | always, as today (✅ run)                                                                                                                                                                                                                      |
| A plain element                         | as in DL#233: no classes, inline styles from the tokens; not one of the elements in decision 14                                                                                                                                                |
| Any other CSS, also in a `.css` file    | never; goes to review                                                                                                                                                                                                                          |

- Adding a second instance changes an existing block from `@scope (.a)` to `@scope (.a, .b)`. The new block is checked like an added one.
- A block may disappear only together with the last region that uses it. Removing a region still needs `design: yes`.
- Override marks don't hide a difference: `override`, `page-scope` and `jay:override` count as differences themselves. It compares the whole CSS body, not the output of `diffCss`, which misses `@import` and `@font-face`.
- `sync` gets the same comparison for the region's CSS, so a re-flatten that also updates CSS passes for every role. Overrides the baseline already has may stay, with the same value; new ones are not a `sync`.

```html
<style>
  @scope (.promo) {
    .card {
      color: black;
    } /* ✅ same as card.jay-html */
  }
  @scope (.promo) {
    .card {
      color: red;
    } /* ❌ differs from the template */
  }
  .card {
    color: black;
  } /* ❌ not scoped to the region */
</style>
<jay:card ref="promo" heading="New">
  <!-- ✅ -->
  <div class="card"><h3 class="card-heading">{heading}</h3></div>
</jay:card>
```

**Which parts a CSS change reaches.** Each changed rule is judged by `design` at every part it can style, in either version of the file:

| Changed CSS                                                                                       | Judged at                                                                      |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Rule in `@scope (.hero)`, in any `<style>` of the file                                            | the parts of all elements that match `.hero`, and the marked parts inside them |
| The same with `to (.price)`                                                                       | without the elements matching `.price` and what is inside them                 |
| `@scope (.a, .b)`                                                                                 | both                                                                           |
| Any other rule: no scope, `:root`, a scope that matches nothing or is more than a list of classes | the whole file                                                                 |
| `@keyframes`, `@font-face`, `@property`, `@layer`, `@import`, also inside `@scope`                | the whole file, because their names are global                                 |
| Any of these in a `<style>` inside a marked part                                                  | also that part, as today                                                       |

This follows the convention jay already has for regions, `@scope (.<ref>)` in the page's `<style>` (DL#196, DL#206). `.x` matches a region with `ref="x"`, for which the compiler makes the anchor, or an element with the static class `x`. An element with a bound class counts as a possible match. The match uses only the classes in the scope, not the selectors of the rules inside it.

```html
<style>
  @scope (.hero) to (.price) {
    h2 {
      color: navy;
    }
  } /* ✅ design on #hero is enough */
  @scope (.hero) {
    h2 {
      color: navy;
    }
  } /* ❌ reaches the locked #price */
  h2 {
    color: navy;
  } /* ❌ whole page */
</style>
<section class="hero" jay-policy="hero">
  <h2>…</h2>
  <p class="price" jay-policy="price">9</p>
  <!-- #price: edit: no -->
</section>
```

- If `.hero` is also used on an element elsewhere in the page, the rule reaches that place too, and needs rights there.
- A role with `design` on the whole page can change any `<style>` in it, except scoped CSS that reaches a locked part. Page-wide rules are judged at the file only, as today, although they can also style a locked part.
- Inherited values such as `color` still flow into parts below the limit.
- The page's source is enough to find every match. A page has only regions, whose markup is flattened into it; importing a full-stack component with its own `.jay-html` is a parse error (`jay-html-parser.ts:1408-1420` ✅, DL#196). The parser still accepts the lower-level `names=` import of regular jay, which jay-stack pages don't use (owner, 2026-12-27).
- ⚠️ Assumed: rules can be compared one by one with `postcss`, as `diff-css.ts` in `compiler-inline-composition` does. The plugin would need `postcss` as a dependency; check first whether that package can be reused.

`ruleId` and `decidedBy` name the rule and selector that decided, e.g. `design:yes` for a text edit. The queries use the same function, so they report `content` as `yes` there.

**Tokens and content tags.** A style change of Q17, or an added, removed or moved element of Q18, becomes a `content` change of its part; the rest of the part's structure is still a `design` change, so one edit can give both. When such a change is resolved, `design: no` takes part as `content: no`, the way `edit: no` does. Variables are resolved with the CSS of the candidate page and its linked stylesheets; changing what a variable means is a CSS change and needs `design`.

**Attributes.** The classifier compares an element's structure (tag, depth, other attributes, also `class` and `style`) without the media attributes of Q14 and without `href` on `<a>`. For elements that are in both versions, a difference in one of these is a `content` change of the element's part. A new element that is not a content tag is `design`, including its image, so `designSystemOnly` still judges added elements as before. ⚠️ Assumed: the alignment in `changedOwners` can also return which elements it paired. If an element changes in structure and media at once, it may count as new; the result is then `design`, which is never looser for a role without it.

### 4. Markers and marked sections

A change inside a `.jay-html` file that both versions have. "Part" is the DL#285 term: a marked element with its subtree.

| Change                                                                              | Today (✅ run)                     | New                                         |
| ----------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------- |
| Element with a unique name removed, or added                                        | `policy`, `content`, `design`      | unchanged                                   |
| One of several with the same name removed, or another added                         | `content`, `design`                | also `policy`                               |
| Marker stripped from one of several, or an existing name put on an unmarked element | `content`, `design`                | also `policy`                               |
| Marked element moved into or out of another part                                    | `content`, `design` in both places | also `policy`, at the old and the new chain |
| Marked siblings reordered                                                           | `design` around them               | also `policy`                               |
| Unmarked element added, removed or moved                                            | `content`, `design`                | unchanged                                   |

**Detection.** Count the markers per part chain in both versions. Where a count went down or up there is one `policy` change ("removed" / "added", or "moved out of" / "moved into" if the name's total stayed the same). Names whose own marker was added or removed are left out of the chains of the parts inside them, as today, so stripping an outer marker doesn't report the inner ones. For a repeated name that can't always be told apart; the result is then an extra change, never a missing one.

Reordering: compare the sequence of marked siblings in each part, and report those outside the longest common subsequence. Moving unmarked content from one side of a section to the other is not seen as moving the section; it stays `design` in the part around it.

Swapping one name between two elements keeps all counts, but shows up as `content` / `design` changes in that part and around it, as today.

**Judging a `policy` change** for one role:

1. `policy` allows it at the marker's chain → allowed, as today.
2. Otherwise it is allowed as `design:yes` if all of these hold:
   - the marker is inside a part that the baseline has;
   - `design` resolves to `yes` both for that part and at the marker's own chain (so `edit: no` or `design: no` on either blocks it);
   - the policy's own selectors for the marker's name pass the limit in Q10.
3. Otherwise it is a violation, reported as `policy:no` or `policy:unset`.

`publish` and `onViolation` resolve at the marker's chain, as for any change. A marker inside a removed part is judged on its own.

```yaml
- selector: '**'
  rules: { design: yes, publish: direct } # includes content; no policy
- selector: 'src/pages/page.jay-html#price'
  rules: { edit: no }
```

```html
<section jay-policy="hero">
  <p jay-policy="tagline">…</p>
  <p jay-policy="price">9</p>
</section>
```

- ✅ edit text and classes anywhere in `hero` except in `price`, and CSS scoped to `hero` without `price` (§3)
- ✅ remove `tagline`, move it inside `hero`, or add `<p jay-policy="editable-text">New</p>` there
- ❌ edit or remove `price`: locked
- ❌ remove or move `hero`, or add a marked section next to it: needs `policy`

A move between two parts passes through `design` only if both parts, and the element at both chains, have `design: yes`.

### 5. `code` for everything else

For an edited file the order becomes: `jay-policy.md` → `policy`; `.jay-html` → `content` / `design` / `policy` (§3, §4); `.css` → `design`; images and media → nothing; **anything else → `code`**.

`package.json` still gets a JSON comparison, for two reasons: a formatting-only edit stays "no change" (✅ run), and a reviewer should see that packages changed. It now gives **one** `code` change, with the summary "dependencies changed in package.json", "other fields changed in package.json", or both. The lockfile and extension lists are no longer needed.

**Selectors for the finer cases.** The file type picks the rule and the selector picks the path:

```yaml
# ✅ code, but no new packages (also blocks adding a package.json for a workspace)
- selector: '**'
  rules: { code: yes, publish: direct }
- selector: '**/{package.json,yarn.lock,.yarnrc.yml}'
  rules: { code: no } # or { publish: review } to allow them with review

# ✅ a designer who may edit one settings file
- selector: '**'
  rules: { design: yes, code: no }
- selector: 'src/content/site-settings.json'
  rules: { code: yes }

# ❌ opens every file type in the folder, including .ts
- selector: 'src/content/**'
  rules: { code: yes }
# ✅ name the extension
- selector: 'src/content/**/*.md'
  rules: { code: yes }

# ✅ a designer who may restyle pages, but not the shared stylesheets
- selector: '**'
  rules: { design: yes }
- selector: 'src/styles/**'
  rules: { design: no } # or '**/*.css' for all of them
```

**`policy` and `code` for specific pages.** A selector with a page folder grants either one there only:

```yaml
- selector: 'src/pages/offers/**'
  rules: { design: yes, create: yes, code: yes, policy: yes }
```

- `policy` here means the markers in those pages: the role can add, remove and move marked sections, also top-level ones and ones that restrict the role itself (Q15). `jay-policy.md` is another path and stays closed.
- `code` here means `page.ts`, contracts and other files in that folder, but not `package.json` or shared code. It limits which files the role can change, not what the code can do: `page.ts` runs on the server with the site's access.
- `code: no` on `package.json` also blocks its scripts; a selector can't tell the fields apart.
- A selector with more literal folders wins: `code: yes` on `packages/app/**` beats `**/{package.json,…}` (specificity ✅ run).
- A lock holds for one role. Another role the user holds can still allow the change (DL#285).

### 6. `publish` in the queries (DL#285 §4 step 3)

`rules.publish` looks at the rules that can apply to a change of that file:

| File                                  | Today                                | New                           |
| ------------------------------------- | ------------------------------------ | ----------------------------- |
| `package.json`                        | `dependencies`, `config`             | `code`                        |
| lockfile                              | `dependencies`                       | `code`                        |
| `.yaml`, `.json`, env and other files | `config`                             | `code`                        |
| source, contracts                     | `code`                               | `code`                        |
| `.css`                                | `css`                                | `design`                      |
| `.jay-html`                           | `content`, `design`, `css`, `policy` | `content`, `design`, `policy` |
| `jay-policy.md`, images and media     |                                      | unchanged                     |

`package.json` now has a single rule, so its answer is exact: `direct` if a role that allows `code` there publishes directly. Before, a role that allowed one of its two rules with `review` made the whole answer `review`.

For a page, `publish` is still about editing it. `create` and `delete` are not counted, as today, so a role set that edits directly but deletes with review keeps `direct`. A UI that offers "delete page" has to rely on `compare` for that action.

`rules.policy` keeps reporting the `policy` rule itself, without the exception in §4. `edits.changePart` includes it (§10).

For files judged by `code`, and for `.css` files, the answer now covers adding and deleting too. Today, one role with `code` direct and another with `delete` and review gives `direct`, while deleting the file gives `REVIEW` (✅ run); that mismatch goes away.

### 7. Part inheritance

**Deleting or moving a file.** The file itself has no part chain, so path selectors decide. For a page that is all: marked parts inside it are not looked at (Q8). For a component's `.jay-html`, the old side is also judged at each marked part inside it, by `design` and the DL#285 cascade. A denial there names the part: "deleting X removes `#legal`, which is locked (rule edit:no)". Edits made during the move are judged on the new path, with the baseline's chain (DL#285 §5).

**Moving a marked section** within a file is judged as in DL#285 §5, by `content` / `design` at the old and the new chain, each with its own cascade. The `policy` change of §4 comes on top. Moving something out of a locked part is still a violation. Between two files it is a removed and an added marker, so §4 applies to each.

### 8. Removed rules in `validate`

`checkPolicy` reports each use as an error:

| Rule           | Message                                         | Suggestion                                                                                                                                           |
| -------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rename`       | Rule "rename" on selector "…" was removed       | Remove it. Moving a page needs `delete` at the old place and `create` at the new one; any other file needs the rule for its type on both paths       |
| `dependencies` | Rule "dependencies" on selector "…" was removed | Remove it; `code` covers `package.json` and lockfiles. To keep packages locked where `code` is `yes`, add a selector for those files with `code: no` |
| `config`       | Rule "config" on selector "…" was removed       | Remove it; `code` covers config files. To open a single file, add a selector for it with `code: yes`                                                 |
| `css`          | Rule "css" on selector "…" was removed          | Remove it; `design` covers CSS and `.css` files. To keep stylesheets closed where `design` is `yes`, add a selector for them with `design: no`       |

A small `REMOVED_RULES` map (name → suggestion) in `schema.ts` holds these texts. New check: `create` or `delete` on a `#name` selector is an error, because they govern pages only; the suggestion is `policy` for the marker, or `delete: no` on the page's path to protect a page that contains the part. The check "`dependencies` cannot match the root manifest" (`check-policy.ts:137`) goes away.

`compare` and the queries ignore rules they don't know, as today (✅ run). So a policy that still says `code: yes, dependencies: no` would allow dependency changes there, and `design: yes, css: no` would allow CSS; only `validate` reports it. Accepted, since no such policy exists outside the examples. Refusing it in `compare` would need an extra check and a way around it to publish the fixed policy.

### 9. API and types

```ts
type Rule = 'content' | 'design' | 'create' | 'code' | 'delete' | 'policy';
// EffectiveRules, decidedBy: the same, without `dependencies`, `config`, `css`, `rename`

type ChangeKind =
  'content' | 'design' | 'css' | 'code' | 'create' | 'delete' | 'policy' | 'sync' | 'move'; // was 'rename'; 'dependency' and 'config' are gone

interface Change {
  fromPath?: string; // a moved file
  // rest unchanged
}
```

`Permissions` gets `edits` (§10). Function signatures, `CompareResult`, `Finding` and exit codes don't change.

**What consumers have to change:**

| Consumer                                                                        | Change                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reads `rules.dependencies`, `rules.config`, `rules.css` or `decidedBy` for them | Read `code`, and `design` instead of `css`. TypeScript reports each use                                                                                                                                                                                                  |
| Reads `rules.rename`                                                            | A page move is allowed if `delete` at the old path **and** `create` at the new path allow it: two `permissionsAt` calls. If the page has a `page.ts`, `code` on both paths too. `from-template` still depends on `compare`                                               |
| Reads `rules.create` or `rules.delete` for a file that is not a page            | Read the rule for its type: `code` or `design`                                                                                                                                                                                                                           |
| Offers "add section" or "delete section"                                        | An unmarked one needs `design`. A marked one also needs `policy` at its chain; inside a marked part, `design: yes` there is usually enough. Read `edits.changePart` (§10), which includes the limit in Q10                                                               |
| Has its own list of rules or labels (permissions panel)                         | Drop the four names; label `code` so that it covers packages and config, and `design` so that it covers CSS                                                                                                                                                              |
| Matches `changes[].kind`                                                        | `rename` → `move`; `dependency` and `config` → `code`; `css` stays. An added or deleted file that is not a page has the kind of its type instead of `create` / `delete`; the summary says which. To detect a dependency change, check the path                           |
| Matches `findings[].ruleId`                                                     | `rename:*`, `dependencies:*`, `config:*` and `css:*` never appear; a CSS change gives `design:*`. A page move gives `delete:*` and `create:*`; another file gives the rule of its type; both can give `edit:no`. Marker changes allowed through `design` give no finding |
| Shows `rules.content` or `rules.design`                                         | `content` is `yes` where `design: yes` includes it, and `decidedBy` can then name a selector that only sets `design`. For a part, `rules.design` covers only CSS scoped to that part                                                                                     |
| Assumes a finding's `path` exists in the candidate, or one finding per change   | A finding for the old side of a move has the old path, and a move can give two findings                                                                                                                                                                                  |

### 10. The permissions library

```ts
import {
  parsePolicy,
  permissionsAt,
  describeRole,
} from '@jay-framework/editing-policy/permissions';

function permissionsAt(
  policy: PolicyFile, // parsePolicy(text of jay-policy.md)
  roles: string | string[], // all roles the user has
  file: string, // the element's file, relative to the project root
  parts?: string[], // the jay-policy names around the element, outermost first: `node.policy` of the inspector
): Permissions;

interface Permissions {
  rules: EffectiveRules; // the six rules and `publish`, all roles combined
  decidedBy: Partial<Record<Rule, { role: string; selector: string }>>;
  onViolation: 'review' | 'block';
  edits: Edits; // new
}

type EditResult = 'publish' | 'review' | 'denied';

interface Edits {
  content: EditResult; // text, images, links
  contentTags: EditResult; // content tags, token colors and fonts (Q17, Q18)
  designSystem: EditResult; // regions from the design system, unchanged
  design: EditResult; // any other design change
  changePart?: EditResult; // add, remove or move the innermost part itself; absent outside any part
}
```

**Why `edits`.** `rules` has one `publish` for everything, and combines the roles before it. That loses what an editor needs:

| Roles                                                              | `rules`                                    | `edits`                                          |
| ------------------------------------------------------------------ | ------------------------------------------ | ------------------------------------------------ |
| writer: `content: yes`; stylist: `design: yes, publish: review`    | `content: yes`, `publish: review` (✅ run) | `content: publish`, `design: review`             |
| one with `designSystemOnly`; another with `design: yes`, by review | `design: yes`, `publish: review`           | `designSystem: publish`, `design: review`        |
| `content: yes`, with `design` unset or `no`                        | `design: no` in both cases                 | `contentTags`: `publish` if unset, else `denied` |
| `design: yes` on the part around a marked child, no `policy`       | `policy: no`                               | `changePart: publish`, unless Q10 limits it      |

Each value is computed per role, as `compare` does for one change, and the best one wins: `publish`, then `review`, then `denied`. `onViolation` says what `denied` leads to. With `designSystemOnly`, `design` is `denied`, and a try always goes to review.

- `changePart` is only about the part's mark: removing the element also changes the part around it, and any part inside it. The caller asks for those with their own `parts`.
- One edit can be of several kinds, and a publish follows its strictest change. So `edits` tells what one change leads to, not the whole publish.
- `rules` stays as it is, for panels that explain the policy.

**One resolver.** `permissionsAt` and `compare` call the same functions for the cascade, for the exception and for `design: no` on content tags. These functions take the policy and names, never a tree, so the library can include them.

**An entry of its own.** `./api` can't be loaded in a browser: it brings in `fs`, `crypto` and the compiler (✅ run: the import fails in Chromium). `permissionsAt` needs none of these. It reaches the HTML parser only because `permissionMap` and `editRulesFor` share files with the classifier (✅ read).

- `editRulesFor` and the resolver move to files that don't import the classifier.
- The entry has `parsePolicy`, `permissionsAt`, `describeRole`, the unknown-role error and the types. It is built as one file, with `minimatch` and `yaml` inside.
- `permissionMap` parses HTML, so it stays in `./api` only. A page that has the inspector doesn't need it: `jay:inspectPartsResult` already lists the parts, and each is one `permissionsAt` call.
- `./api` keeps exporting everything, so server code doesn't change.

✅ Run with a temporary build of today's code: 126 KB, 42 KB gzipped (the HTML parser would add about 250 KB). Imported in Chromium from the smoke test's dev server as `/@id/@jay-framework/editing-policy/permissions`, it gave the expected result for all 5 cases of `expected-at.json`. `edits` is not prototyped.

```mermaid
flowchart LR
  F[jay-policy.md] --> L
  R[user's roles] --> L
  I["inspector: file + parts"] --> L
  L["permissionsAt()"] --> P[what-is-this.html]
  L --> A[AIditor]
  L -. same resolver .- C[compare]
```

**`what-is-this.html`** gets the policy text from one dev-only action, `policy.file`, and computes roles, permissions and tints in the page. The actions `policy.roles`, `policy.at` and `policy.map` go away, and hovering no longer needs a request per element.

**AIditor** can call the library on its server or in the browser. In both cases its server supplies the roles and the published policy, never the browser (DL#285 Q13).

The result is advice for a UI. `compare` remains the gate: only it sees the edit itself, for example whether a region is an exact copy.

## Files to Change

| Area                                | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine                              | `lib/policy/{schema,check-policy}.ts`, `lib/changes/{types,classify}.ts`, `lib/changes/classify-jay-html.ts`, `lib/compare/{resolve,compare}.ts` (also the verifier's path for `css`), `lib/semantic/{verify,regions}.ts`. `scope-css.ts` and `CONTENT_TAGS` move from `stack-cli` to `compiler-inline-composition`; `design-system-validator` exports its variable resolution from `./design-tokens`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Permissions library                 | `package.json` (`./permissions` export, `build:types`), `vite.config.ts` (its own browser build), new `lib/permissions-entry.ts`; `lib/permissions/permissions.ts` (`edits`), `permissionMap` and `editRulesFor` in files of their own                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Compare goldens                     | `fixtures/compare/policies/{main,permissive,review}.md` and all six `expected/*.json` (`config` / `dependency` → `code`; `css:no` → `design:designSystemOnly` for `client`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Query fixtures                      | `fixtures/permissions/policy.md`: `coder` drops `dependencies`, and its `package.json` selector becomes `{ publish: review }`. `stylist` drops `css` and gets `content`. `expected-at.json` and `expected-map.json`, by hand                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Policy fixtures                     | `policies/valid.md`, `project/valid/jay-policy.md`; `invalid/section-on-non-jay-html.md` uses `design`; `invalid/dependencies-non-manifest.md` is replaced by `removed-rules.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Existing `compare-roles/` cases     | `union` and `nested-three-levels` have `design: yes` without `content`, so text results can change (✅ grep). Those with `css: yes` drop it; `own-tag` changes a class, which stays `design`, so its result doesn't change. Check those that add, remove or move markers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| New `compare-roles/` cases: files   | `page-with-code` (**a designer adds a `.ts` in a new page folder → finding**; the same page without it passes), `delete-page-with-code`, `component-markup-only`, `component-with-code`, `move-service`, `move-out-of-locked`, `move-into-locked`, `move-union`, `move-publish`, `move-and-edit`, `move-from-template`, `move-asset`, `packages-locked`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| New `compare-roles/` cases: markers | `marker-repeated-remove`, `marker-repeated-add`, `marker-strip-one`, `marker-reuse-name`, `child-add`, `child-add-for-other-role`, `child-remove`, `child-remove-restricted`, `child-add-permissive`, `child-move`, `top-level-remove`, `top-level-move`, `top-level-reorder`, `move-between-parts`, `css-scoped-to-section`, `css-page-wide-from-section`, `css-scope-around-locked`, `css-scope-class-reused`, `css-file-page-grant`, `css-file-closed`, `region-add-with-css`, `region-add-second-instance`, `region-add-nested`, `region-css-changed`, `region-css-unscoped`, `region-css-import`, `region-override-new`, `region-sync-css`, `design-system-iframe`, `content-image`, `content-token-value`, `content-token-variable`, `content-not-a-token`, `content-tags`, `content-tag-with-ref`, `content-tags-design-no`, `page-scoped-policy-and-code`, `design-includes-text` (each row of the table in Design §3), `delete-page-with-locked-part` and `move-page-with-locked-part` (pass), `move-page-edit-locked-part`, `delete-component-with-locked-part` and `move-component-with-locked-part` (findings) (Q8) |
| Other tests                         | `classify`, `check-policy`, `describe-role`, `parse-policy`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Smoke test                          | `jay-policy.md` (`developer` drops four rules, `stylist` drops `css` and now also edits text, so its comments change); `public/what-is-this.html` (its own `RULES` list, `:368`; imports the library instead of calling actions); `src/plugins/policy-inspector/tools.js` (only `policy.file` stays); `test/smoke.test.ts` (`stylist` description, `:967`, and its results, `:1002-1019`). The `/policy` page has no rule names and stays                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Agent-kit                           | `devops/editing-policy.md`: format, rules table (`create` / `delete` = "pages"), moves, selector recipes, queries. `designer/editing-policy.md`: adding, moving and removing a marked section, what a designer can do inside a section with `design`, scoping its CSS with `@scope`, what `content` and `design` cover, and marking children for others. `designer/handling-policy-feedback.md`: `dependencies: no` → `code: no`, `css: no` → `design: no`, and a move that fails `delete` or `create`. `developer/editing-policy.md`: `code` covers packages, config and new code files; a new contract needs `code` only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| No change needed                    | `.cursor/skills`, the `jay` skill, `docs/`, stack-cli's agent-kit templates: none name these rules (✅ grep)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Design logs, once this is approved  | ↩️ on DL#231 (rules table, "a moved page is one `rename`", "a new contract is a `code` change with `create`") and DL#285 (§1 `Rule`, §4 step 3), and on their index lines. ⚠️ Correction on DL#231: the shipped `create` / `delete` / `rename` never governed sections, and `policy` missed markers with a repeated name                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

`describeRole` lists `content` as `yes` where `design: yes` includes it. It gets shorter, e.g. `designer`: `content, design, create, policy: yes; code and delete: no; publish: direct; except jay-policy.md policy: no`.

## Verification Criteria

1. Moving a page out of `src/pages/legal/**` (`edit: no`, `block`) gives `BLOCK` with `edit:no` on the old path. Today it gives `PUBLISH`.
2. Moving a page into a locked area gives `BLOCK` with the finding on the new path.
3. With the `main` policy, moving a page passes for `developer` and fails for `designer` and `client`, as today.
4. For every file-move fixture without edits, the disposition is the stricter of "only delete the old file" and "only add the new file".
5. A move is one entry in `changes`, with `kind: 'move'` and `fromPath`, and one line in the markdown report.
6. `direct` on one side and `review` on the other gives `REVIEW`; `direct` on both gives `PUBLISH`.
7. Two roles, one allowing `delete` and one `create`: each alone fails, together they pass.
8. A moved image gives no change for any role.
9. For every example policy, dispositions of the existing `compare/` fixtures don't change; only kinds, rule ids and texts do. Exception: fixtures where a role with `content` adds or removes a content tag or sets a token.
10. A `package.json` edit that changes only formatting gives no change; dependencies plus scripts gives one `code` change.
11. `code: yes` on `**` with `code: no` on `**/{package.json,yarn.lock}`: a dependency change and a new workspace `package.json` fail and a `.ts` edit passes. With `publish: review` instead, the dependency change gives `REVIEW` without a finding.
12. `validate` reports each removed rule with its replacement, and nothing for the updated examples.
13. No query result, `describeRole` text, change or finding contains `rename`, `dependencies` or `config` as a rule or kind, or `css` as a rule.
14. `rules.publish` for `package.json`, a lockfile and a `.yaml` file agrees with `compare` for one role and for a union.
15. Smoke test passes, and the panel at `/what-is-this.html` lists six rules.
16. The example designer: a new page with only `page.jay-html` passes; with a `page.ts` it gives one finding, `code:no` on `page.ts`. A new markup-only component passes; one with a `.ts` or contract gives `code:no`.
17. A role with `delete: yes, code: no` can delete a markup-only page, but not one with `page.ts`.
18. `create: yes` alone admits no file other than a page.
19. Each row of the table in Design §3 and §4, and each ✅ / ❌ example, has a fixture with exactly the listed result.
20. Every DL#285 lock-evasion fixture (criterion 15 there) keeps its disposition or gets a stricter one.
21. A role without `policy` can't put an existing name on another element of the page, outside the exception.
22. In a part with `design: yes`, a child restricted by its own selector can't be removed without `policy`, and a child with a name that gives the role more rights can't be added.
23. With `delete: yes` (and `create: yes` for a move), a page with a locked part can be deleted or moved; editing the locked part during the move fails. Deleting or moving a component with a locked part fails with a finding that names the part.
24. A role with only `design: yes` can edit text and the page's `<style>`, in `compare` and in the queries; with `content: no` on the same selector it can't edit text.
25. A role with `design: yes` for the whole file, without `policy`, can't remove, move or reorder top-level marked sections.
26. A role with `design: yes` only on `#hero` can edit CSS in `@scope (.hero)`, but not page-wide CSS, also when that `<style>` is inside `hero`. Each row of the reach table in Design §3 has a fixture.
27. `design: yes` on `src/pages/offers/**` allows `page.css` there but not `src/styles/theme.css`. On `**` it allows both, unless `src/styles/**` has `design: no`.
28. A role with only `content` can replace an image, a video, their alt text or poster, and the `href` of a link, but can't change `class` or `iframe src`.
29. `policy: yes` and `code: yes` on `src/pages/offers/**` allow marker changes (also removing a marker that restricts the role) and `page.ts` edits there, and not on another page, in `jay-policy.md` or in `package.json`.
30. `validate` rejects `create` and `delete` on a `#name` selector.
31. With `design: designSystemOnly` and `content: yes`, adding a region the way `jay-stack sync` writes it (import, markup, CSS) gives no finding; so does a second instance and a region with nested regions. Changing one declaration, adding an unscoped rule, an `@import` or a `jay:override`, or editing a `.css` file gives a finding.
32. Adding `override` to an element of a region never makes a restyle pass, for `design: no` and `designSystemOnly`. A re-flatten that keeps the overrides of the baseline still passes.
33. A role with only `content` can set a text color or font to a token, as a value or as a `var(…)` that resolves to one; wrap a word in `<strong>`; and add a list item or a paragraph. It can't use `red`, an undefined variable, a class or a spacing token, and can't add a `<div>` or an element with `ref`. With `design: no` on the same part it can do none of these.

34. `@jay-framework/editing-policy/permissions` loads in a browser and imports no Node module and no compiler package; a test bundles it for the browser and fails otherwise. For every query fixture it gives the same result as `./api`.
35. `edits` has a fixture for each row of its table in Design §10, and for `changePart` with `policy: yes`, the exception, its limit in Q10, and an exception that only holds across two roles (`denied`). For each `compare-roles/` fixture with a single kind of edit, `edits` agrees with the disposition of `compare`.
36. `what-is-this.html` shows the same panel and tints as before for the roles in the smoke test, without a request per hovered element.

## Scope Pre-mortem

| Not handled                                                                                                                                            | Decision                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deleting or adding `jay-policy.md` was judged by `delete` / `create`, not `policy` (DL#285)                                                            | Was out of scope; decision 5 now covers it, because the rule for that file is `policy`. No extra work                                                                            |
| Adding, removing or moving an **unmarked** section                                                                                                     | Stays `design` / `content`. Mark it to govern its removal and position                                                                                                           |
| Moving unmarked content past a marked section                                                                                                          | Changes where the section appears, but is only a `design` change of the part around it                                                                                           |
| `create: from-template` for a section                                                                                                                  | Given up with Q2. Needs its own rule if someone asks for it                                                                                                                      |
| `delete: no` doesn't stop a role from deleting a component's `.jay-html` (`design`), a `.css` file (`design`) or code (`code`)                         | Follows from decision 5. Lock such files with a selector                                                                                                                         |
| A page made with `create: from-template`                                                                                                               | One template region is enough, as today (DL#233 v1); the rest of the new page, with its CSS, is not checked. Requiring that the page is only regions would need its own decision |
| `designSystemOnly` without `content`                                                                                                                   | Adding a region that has text gives a `content` finding. The example client has `content: yes`                                                                                   |
| A role for CSS without markup, or markup without CSS                                                                                                   | Given up with Q13; reintroduce when a real role needs it                                                                                                                         |
| Text and markup inside a new page                                                                                                                      | Not judged by `content` / `design`, as today (DL#231 §13)                                                                                                                        |
| A pages folder other than `src/pages`                                                                                                                  | Its pages are judged by `design`. Same limit as `overrideRoute` today                                                                                                            |
| A role with `delete` and `create` can delete a page with a locked part and publish it again later without that part                                    | Follows from Q8. Such a role decides which pages exist. If the part must stay, use `delete: no` on the page                                                                      |
| Moving a page away from an exact-path part selector (`src/pages/a/page.jay-html#legal`) drops that lock, even for an edit in the same publish (✅ run) | Not new: delete and re-create does the same. Guide: use `src/pages/**/page.jay-html#legal`, or `delete: no` on the page                                                          |
| One "moved page" entry for a whole folder                                                                                                              | Defer until a report needs it                                                                                                                                                    |
| Telling dependency edits from script edits in `package.json`                                                                                           | Dropped on purpose; the change summary still says which                                                                                                                          |
| Asking for many elements in one call                                                                                                                   | Not added: call `permissionsAt` per element. Add it if a measurement shows a need                                                                                                |
| `overrideRoute` is still not enforced                                                                                                                  | As before (DL#285 Q8)                                                                                                                                                            |

## Implementation Plan

After approval, tests first in each phase:

1. **Vocabulary:** `schema.ts` and `check-policy.ts`; remove the four rules from every example and fixture policy.
2. **`code` for everything else:** `classifyModifiedFile`, `editRulesFor`, `ruleForKind`; update the compare goldens and the query fixtures.
3. **Files:** `fileKind`, `detectMoves`, `judgedAs`, messages, the file cases in `compare-roles/`, and the test for criterion 4.
4. **`design` includes `content`, and governs CSS:** the resolver, the `css` → `design` mapping, with every `css` change unproven for `designSystemOnly` until step 6, then the query fixtures.
5. **Attributes and CSS reach:** move the media attributes and `href` on `<a>` to `content`; compare CSS rules, find the parts they reach, one `css` change per part.
6. **Regions:** compare added regions and their CSS with the template, for `designSystemOnly` and `sync`; the override fix; the token match with resolved variables; then tokens and content tags under `content`.
7. **Markers:** count markers, detect moves and judge them by `policy`; then the exception and its limit; then locked parts in deleted components. Run the DL#285 lock-evasion fixtures after each step.
8. **Permissions library:** `edits`, the new entry with its browser build and test.
9. **Smoke test:** policy, `RULES` list, expected description; the page uses the library.
10. **Docs and design logs:** the agent-kit guides, and the markers on DL#231 and DL#285.

Then `yarn confirm:changed`.

## Trade-offs

- **Less can be said per rule.** "May move but not delete", "may edit dependencies but not scripts" and "may edit CSS but not markup" are gone. No example policy uses them.
- **`code` is wider than its name.** It covers `DESIGN.md`, markdown and static HTML, which mostly don't run on the build machine. The alternative, a list of harmless file types, would have to be kept right forever; an unknown type is safer as `code`.
- **An old policy is caught only by `validate`,** not by the gate. That is fine while the only policies are the examples in this repo.
- **`create` and `delete` depend on what the file is.** The rule for "added a file" can't be read from the action alone. In return, a role with `code: no` can no longer add a code file through `create`.
- **`design: yes` can't be read alone:** it also allows text, and CSS only within its area. In return, a page designer needs one rule instead of three. "Design but no text" is still possible with an explicit `content: no`.
- **Section designers must scope their CSS.** An unscoped rule in the page's `<style>` is rejected even if it only happens to match their section. Proving that for any selector isn't practical, and `@scope` guarantees it.
- **`designSystemOnly` accepts only exact copies.** A region that is adapted while being added goes to review, even for a small change. That is the point of the value; props and text stay free.
- **`content` can load an image from any address.** If that matters, use `publish: review`.
- **Marked copies need `policy`.** Outside a part with `design: yes`, a role without it can't duplicate or remove a marked card, even if others share its name. The alternative, letting existing names through, lets a role give itself rights.
- **The exception makes `policy` harder to explain:** the answer depends on the part around the marker and on the child's own selectors. Without it, a designer needs `policy` for every section they build inside their own area.
- **A move can give two findings.** It is longer to read, but each one names the path and rule to fix.

## Implementation Results

2026-12-28. All ten phases are implemented. The `override` fix (decision 24) went ahead in a pull request of its own, #283.

### Deviations

1. **The `override` fix is wider than planned.** A restyle inside a content slot or a nested region also passed as a `sync`. The candidate region is now compared with what `sync` makes of the baseline region.
2. **`scope-css.ts` stays in `stack-cli`.** The plugin parses `@scope` with `postcss` for the reach of each rule anyway (`lib/changes/css.ts`), so the string helpers were not needed. Only `CONTENT_TAGS` moved.
3. **A changed element is not a removed and an added one.** Taken literally, Q18 made a new class on a `<p>` both `content` and `design`. Elements that are in both versions are paired first; their change is `design` only.
4. **A role with only `designSystemOnly`, without `content`, can no longer add a content tag** such as `<hr>`. By Q18 that is `content`. Before, it passed as an added plain element. Two `compare-roles` fixtures and one in `compare-semantic` now add a `<div>`, so they still test `designSystemOnly`.
5. **`sync` also covers the content tags** a re-flatten adds or removes. Changed text is still judged by `content`.
6. **The limit in Q10 doesn't apply to reordering.** The marker stays, so nothing is escaped; `design` at both places decides.
7. **A new part with a known name** (a `#card` with a marked child, both added in `hero`): the exception looks at the innermost part that the baseline has, here `hero`.
8. **`changePart` is the stricter of adding and removing,** since the caller doesn't say which.
9. **`permissionMap` returns `edits` too.** Locked parts in deleted components were done in phase 3 instead of 7. The browser build has a config file of its own, `vite.permissions.config.ts`.
10. **A moved file that was also edited** is one change, unless it is a `.jay-html`, whose edits are listed as well.
11. **CSS details the table in §3 doesn't have:** a scope inside `@media`, `@supports` or `@container` still counts; the attributes of the `<style>` are part of its rules; the order of rules counts.
12. **Some fixtures have other names** than in "Files to Change". The cases are the same or more.
13. **Two holes found by trying to get around the finished rules,** both closed. `style="color: red !important; color: <token>"` counted as a token, because `parseInlineStyle` keeps only the last declaration; the check now reads all of them. And a `<link rel="stylesheet">` added inside a part with `design: yes` styled the whole page; it is now also a `css` change of the file.

### Known limits

- Removing a region also removes its content tags, so a role with `design: no` gets two findings for it.
- An element whose class changes, next to a removed one with the same tag, may be paired with the wrong one. The result is `design`, never less.

### Verification

| Tests                         | Result  |
| ----------------------------- | ------- |
| `editing-policy`              | 889/889 |
| `compiler-inline-composition` | 102/102 |
| `design-system-validator`     | 437/437 |
| `stack-cli`                   | 367/367 |
| smoke test example            | 178/178 |

- `edits` agrees with `compare` for every `compare-roles/` case with a single kind of edit, except four `sync` cases and a deleted file, which only `compare` can judge (criterion 35).
- No disposition in the existing `compare/` goldens changed (criterion 9).
- `dist/permissions.js` has no imports; 272 KB, 63 KB gzipped, not minified.

### Claims falsified

- DL#233, a `sync` is proven by `diffBodies`: it skips overrides, slots and nested regions. Corrected there.
- Prior Art, "the helpers move to `compiler-inline-composition`, so that the plugin can use them": not needed (deviation 2).
- §3, "check first whether that package can be reused" for `postcss`: `diffCss` doesn't expose the rules, so the plugin depends on `postcss` itself. Comparing rule by rule works.
- §3, "the alignment in `changedOwners` can also return which elements it paired": true after moving it to a shared `lib/changes/align.ts`.
- §10, the size of the library: 63 KB gzipped, not 42 KB.

### Changes after review (owner, 2026-12-28)

1. ↩️ **`designSystemOnly` includes `content`**, as `yes` does, and in the same place of the cascade. This reverses Q11's last line and the last row of the first table in §3. An explicit `content: no` still wins, and a nearer `design: no` still denies content tags. Deviation 4 no longer applies.
2. **A `<script>` that runs needs `code`,** wherever it is in a `.jay-html`: to add, change or remove it, and in an added page or component. Before, its text was `content` and its element `design`, so a copywriter could edit an inline script, and `create` alone could bring one in. Moving a page that has one needs no `code`. `application/jay-…` scripts and JSON-LD are data and are judged as before. `rules.publish` of a `.jay-html` now takes `code` into account.
3. **`validate` reports a script in the `<body>` as an error,** `SCRIPT-IN-BODY`, also with `jay-script="allow"`. It can't be suppressed: jay writes every body script at the end of the page (`generate-ssr-response.ts:242` ✅ read), so the head with `defer` does the same.
4. **Scripts in the `<head>` stay as they are:** an error without `jay-script="allow"`, silent with it (`jay-html-parser.ts` `validateAndCollectScripts` ✅ read). The guide said that external ones only give a warning; it is corrected.

**Known limit:** an `on…` attribute also runs code but is still `design`. `validate` reports it as an error (`INLINE-EVENT-HANDLER`).

**Claim falsified:** decision 14 and Q16 allow a script that is part of a region's template. It now needs `code`, and `validate` rejects it in the body.

### Merge with main (2026-12-28)

- **Renumbered from #289 to #291:** another log took 289 on `main` first.
- **Known limit with DL#289:** `jay-stack sync` now also copies the headless imports of a template into the page. An import with `template=` passes `designSystemOnly` as before. A plugin import without `template=` goes to review, because the check doesn't compare it with the template it came from (`regions.ts`, `isRegionImport` ✅ read).

### Follow-up: imports that `sync` carries (owner, 2026-12-28)

`designSystemOnly` now accepts an added headless import when the template of a region on the page declares the same one, so the known limit above is gone. Same means: equal attributes, with relative paths counted from the project root, and equal props. An import with a `key` never counts, because `sync` doesn't carry it (DL#289 decision 5). `RegionCopies.carriedImports` reads the templates that comparing the regions already loaded.

- Fixtures: `region-carried-imports`, `-had` (the page already has one of them), `-props`, `-path`, `-alone`. The first page is what `jay-stack sync` writes for the same input ✅ run.
- Tests: `editing-policy` 921/921.
- Owner decision: `validate` stays silent for a script in the `<head>` with `jay-script="allow"`.
- Claims falsified: none.
- Fixed in review (PR #286): the template of a region that was removed, where `design: yes` allows that, still accepted its import elsewhere in the page (`-removed`); and props with their keys in another order counted as different (`-props-order`, `-props-list`).

⚠️ Changed by DL#293: §10, the browser library no longer has `parsePolicy` or `yaml`, and is minified (12.5 KB gzipped). The server parses the policy and sends it as JSON; `policy.file` returns `{ policy }`.

### ⚠️ Correction: addresses that run code (2026-12-31)

Q18 says that the policy doesn't look at the address of a link, because `validate` reports `javascript:` as an error. That was wrong as a guard: `compare` asks for a `validate` result only with `correctness.validate`, and `validate` misses an address that starts with a control character and can be told to allow one (`allow-javascript-url`; `validate-html-safety.ts:84-129` ✅ read). So a role with only `content: yes` could publish code that runs for visitors: `href="javascript:alert(1)"` gave one `content` change ✅ run.

- **Now such an address is `code`, like a `<script>`,** next to the `content` or `design` change of the element. It counts when it is added, changed or removed, also in an added page or component (`lib/changes/script-url.ts`, used by `scripts.ts`).
- **What counts:** `javascript:` and `vbscript:` in `href`, `xlink:href`, `src`, `action`, `formaction` and `data` of any element, and in `to`, `from`, `by` and `values` of `<set>` and `<animate>`. Spaces, control characters and entities are read as a browser does, and a binding counts as empty, so `{x}javascript:` is `code`. Any `srcdoc` is `code`, because its scripts run with the rights of the page.
- **Not covered:** an address that comes from a binding as a whole, `data:` addresses (browsers don't open them from a link, and in a frame they have no access to the page), and props of regions with another name than these attributes. The known limit about `on…` attributes stays.
- Tests: `test/script-url.test.ts` and the case `compare-roles/script-url`. `editing-policy` 963/963.
- Claims falsified: Q18, "`validate` already reports" such an address "for every role".
