# 273 - Design tokens board layout

**Status: [Implemented]** — adapts the DSV settings page (DL#269/#270) to the "Design tokens board" artifact
(`/Users/yoav/work/jay/temp/design-tokens/Main.dc.html`, 1440×900).

## Decisions for the Implementer (TL;DR)

- **Layout (adopt as-is):** top bar (title · search · save-status badge · **Save to DESIGN.md** · **New / replace…**),
  left rail (**Files** cards: path, label · N tokens; **Token types**: Overview + one row per kind with counts), center
  **board** (Overview card, then one section per kind with kind-specific cards), right **inspector** (breadcrumb, name,
  preview, fields, "In DESIGN.md" YAML snippet, actions).
- **Clicking a token type scrolls the board** to that section (the board shows all kinds of the selected file).
- **Kind-specific board cards:** color swatch grid; typography specimen rows ("Quick brown fox jumps" in the style);
  spacing bars; rounded tiles; motion rows; component previews; breakpoint bars. They reuse the existing add-menu
  preview builders where they fit.
- **Inspector replaces the editor panel:** preview on top (colors add a WCAG contrast check: on-light / on-dark AA
  badges, computed client-side), then the fields, then a read-only **In DESIGN.md** snippet of the token's YAML
  (cut from the frontmatter source text, so it shows the real file).
- **Overview card = the file:** `name` (frontmatter scalar) + the instructions textarea ("Brand & style overview",
  collapsed with Show more). This replaces the "select a file → instructions" editor.
- **Save** stays one action (DL#269): the badge shows "N unsaved changes" / "All changes saved"; Discard moves into the
  badge's menu (or next to Save — Q6).
- **Scope from Q&A:** one level of YAML groups; rename / duplicate / delete; references anywhere (resolved for
  previews and validation, raw in the editor); every kind editable (components with property rows); `description`;
  no Regenerate button (regenerate on open and on Save).
- **Kept from DL#269/#270 unchanged:** token model, comment-preserving splices, verify-before-write, multi-file, New /
  replace flow (opens as a modal/drawer over the board), read-only reasons.

## Gaps between the artifact and the current model

| Artifact feature                                          | Current model                                                                        | Proposal |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------- |
| Color **groups** (Surface, Brand, Text) edited as a field | `DESIGN.md` colors are a flat map; onsko groups them with comments (`# Backgrounds`) | Q1       |
| **Name** editable (rename), **Duplicate**, **Delete**     | DL#269 scope: rename/add/delete out of scope (refs, CSS usages)                      | Q2       |
| **Link token…** (value = `{colors.x}`)                    | `{ref}` resolved only inside `components` by `parseDesignMd`                         | Q3       |
| `description`, `version` on Overview                      | Only `name` is read; no `description`/`version` keys                                 | Q4       |
| Editing **all kinds** (motion, components incl. CSS rows) | Editable: color, spacing, rounded, typography (family/size/weight)                   | Q5       |
| No Validation / Regenerate controls                       | Validation view + Regenerate button (DL#269 UI feedback)                             | Q6       |

## Questions and Answers

**Q1. Color groups.** The artifact nests YAML (`colors: surface: surface-base: …`); that's a `DESIGN.md` format change
(parser, validators, add-menu ids). Proposed: **no format change** — the group is the nearest preceding comment inside
the section (`# Backgrounds` → "Backgrounds"), shown as a read-only label and used to group cards; tokens with no
comment above go under "Ungrouped".
**A (yoav):** the spec allows YAML groups, so support them. The spec allows up to 20 levels (e.g. theme → group →
token); **we support one level** (`colors: surface: base: …`). Spec (google-labs-code/design.md `docs/spec.md`):
groups are allowed in `colors`, `typography`, `rounded`, `spacing`, have no behavior, and flatten to dot paths
(`colors.surface.base`). A flat key and a grouped key that flatten to the same path is an error.

**Q2. Rename / Duplicate / Delete.** Proposed: **Duplicate** and **Delete** in scope (insert/remove a key, comment- and
order-preserving; Delete warns when other tokens `{ref}` it). **Rename** out of scope (it's a refactor across CSS and
refs — the agent's job); Name is shown read-only.
**A (yoav):** ok, and **rename is in scope too**. No ref/usage warnings: finding every CSS use is hard, so after a
rename or delete the validators report broken uses and the agent fixes them.

**Q3. Link token.** Proposed: in scope for colors only: value `{colors.x}` is written as a quoted string, and
`parseDesignMd` resolves `{refs}` in colors too (today only components). The swatch shows the resolved value.
**A (yoav):** support any kind of reference in theory. **Gap analysis (✅ verified in code):** every consumer reads
tokens through `parseDesignMd` (`add-menu-item-builders.ts:204-243`, `validators/design-tokens.ts:58-82`,
`design-font-fallbacks.ts:180`, `design-md-sources.ts:148`), which resolves `{refs}` **only inside `components`**
(`parse-design-md.ts` `resolveReferences`). So the gap is concentrated:

1. **Resolve everywhere:** run the existing resolver over every section (it already walks the raw tree by dot path,
   so grouped targets like `{colors.surface.base}` work). Chains resolve. Cycles and unknown paths stay unresolved
   and are reported (the spec is silent on cycles; its linter has `broken-ref`).
2. **Keep raw and resolved:** the editor shows and writes the raw `{…}`; previews, add-menu items and validators use
   the resolved value (a swatch can't render `background:{colors.x}`).
3. **Validation:** a `design-tokens-refs` rule (error) for unresolved and cyclic references in `DESIGN.md`.
4. **Editor:** "Link token…" lists primitive token paths (all kinds; same-kind first), plus composite typography for
   component `typography` (the spec allows composite targets only in components).
5. **Write:** `{…}` must be quoted in YAML (a plain `{` starts a flow map). `stringify` already quotes it, and
   verify-before-write catches any miss.

**Q4. description / version.** Proposed: `description` becomes an optional frontmatter key (read + edit); drop
`version` (not part of the format).
**A (yoav):** ok.

**Q5. Which kinds are editable.** Proposed: as today (color, spacing, rounded, typography family/size/weight), plus
typography `lineHeight`/`letterSpacing` and breakpoints (all plain scalars). Motion and components stay read-only
(nested/compound values) — the inspector shows the YAML snippet and the read-only reason.
**A (yoav): why read-only?** No fundamental reason: motion presets and components are maps of scalars, like
typography, which is already editable. Two real differences:

- **Components have an open property set** (spec: `backgroundColor`, `textColor`, `typography`, `rounded`, `padding`,
  `size`, `height`, `width`; unknown properties accepted with a warning). Editing needs add/remove property rows,
  which are key inserts/deletes (the same machinery as Duplicate/Delete).
- **Motion naming differs from the spec:** DSV reads `animations` with `duration`/`easing`. The spec defines `motion`
  with `duration`/`delay`/`timingFunction`. Read both (spec first) and write in the file's own section and keys.

→ **Both editable.** Components get property rows (key/value, add/remove).

**Q6. Validation, Regenerate, Discard.** Proposed: Regenerate is removed — the catalog is regenerated when the page
opens and on every Save. Validation is a top-bar button that swaps the board for the validation view (as now). Discard
sits next to Save.
**A (yoav):** ok.

## Implementation Plan

1. **Parser (`parse-design-md.ts`):** flatten one level of groups to dot-path keys (`surface.base`) with a `group`
   per token; resolve `{refs}` in every section (chains ok; unknown/cyclic left raw and reported); read spec `motion`
   (`duration`/`delay`/`timingFunction`) alongside `animations`. Consumers keep their flat maps. Fixtures with a
   grouped + referencing `DESIGN.md`; existing validator and add-menu tests stay green.
2. **Validator:** `design-tokens-refs` (error) for unresolved/cyclic references.
3. **Read model (`design-md-edit.ts`):** `group`, raw + resolved value, `description`, per-token `yamlSnippet`; every
   kind editable (motion fields; component property rows).
4. **Write model:** set group (move the key between group maps), rename, duplicate, delete, add/remove component
   property, `description`. All are key-level edits on the yaml Document, followed by verify-before-write.
5. **Page:** artifact layout (top bar, rail, board with kind cards, inspector with contrast check and Link token…),
   search, scroll-to-section, New / replace as an overlay, Validation view, regenerate on open; Regenerate button
   removed.
6. **Live check** on onsko at 1440×900 against the artifact screenshots.

## Verification criteria

- Side-by-side with the artifact at 1440×900: same regions and order; each kind renders its card type.
- Editing, saving, duplicating, deleting keep comments and untouched lines byte-identical (fixtures).

## Implementation Results

**Parser (`parse-design-md.ts`):** groups flatten to dot paths with a `groups` map (`colors.surface.base` →
`surface`); any depth is read, the editor edits one level. One resolver runs over every section and follows chains;
unknown, cyclic and (outside components) group/composite targets stay as written and land in `refProblems` with the
reference **as written at that token** (not the chain link that closed a loop). The spec's `motion`
(`duration`/`delay`/`timingFunction`) is read alongside `animations` (`timingFunction` → `easing`). New:
`description`, `makeDesignValueResolver`. All existing consumers keep their flat maps: no validator changes needed.

**Validator:** `design-md-refs` is a **project** validator (DL#232), not a per-page one. A broken reference is reported
once, against its `DESIGN.md`, not on every page. Codes: `DS-REF-BROKEN` (unknown / cycle / group) and
`DS-DESIGN-MD-INVALID` (frontmatter doesn't parse).

**Read/write model (`design-md-edit.ts`):** tokens carry `section` (`motion` or `animations`, per file), a dot-path
`name`, `group`, raw + resolved value or fields, and a `yaml` snippet. Every plain-valued token of every kind is
editable; aliases and deeper nesting are read-only with a reason. Edits:

- **Values:** scalar splices (unchanged); map fields set / add / delete (`null`).
- **Metadata:** `name` / `description`; a new root key goes right after the spec's metadata keys.
- **Structural ops:** `rename` (in place, or a move to another group, creating it), `duplicate` (next to the original)
  and `delete`. An emptied group is removed.
- **Verification:** value edits are verified, then ops are applied on the Document and verified again (parse,
  postconditions).

**Page:** the artifact layout:

- **Top bar:** search, unsaved badge, Discard, Save to DESIGN.md, New / replace…, Validation.
- **Rails:** files and token types. A type click scrolls the board through the `boardSections.sectionAnchor`
  collection ref (`find` + `exec$`).
- **Board:** an Overview panel (name, description, instructions), then one section per kind with group headings.
- **Inspector:** preview first; the color preview has contrast chips. Then Name, Group, Value with a color picker and
  Link token…, or field rows with Add field…. Then the YAML snippet, Duplicate and Delete.

Rename (on change of Name or Group), duplicate and delete **save immediately**, together with the pending draft; value
edits stay in the draft until Save. The catalog is regenerated when the page opens; the Regenerate button is gone.
New / replace is an overlay. Validation replaces the board.

### Deviations

1. **Previews are data-bound style properties** (`style="background: {swatch}"`), not `innerHTML` from the add-menu
   builders. This removes the `queueMicrotask` preview workaround (DL#269 deviation 7), and the PR #251 review finding
   about `url(...)` no longer applies to the page. Values go through `cssSafe` (no `;`, braces, markup, `url(`,
   `image-set(`, `expression(`). Preview fonts fall back to `system-ui, sans-serif`, because the settings page doesn't
   load the site's fonts.
2. **The Link token… select is on scalar tokens only.** In map fields a `{ref}` can be typed; the resolved value is
   shown under the field.
3. **Contrast chips** compare the color against `#ffffff` and `#1b1a19`, as in the artifact.
4. **Generated types:** the page imports `PageElementRefs` / `PageViewState` from `./page.jay-html` (type-only)
   instead of hand-written ref types.

### Verification

- DSV tests 401/401, including new ones: parser groups and references; `design-md-refs`; board edits with full-text
  fixtures (`expected-board-*`); the page model. Type check clean; `yarn build` incl. `validate-plugin` green
  (it caught a missing `$parent.` in nested `forEach`s).
- **Live on onsko** (synced build, headless Chromium, 1440×900):
  - The board renders 127 tokens in 7 types; scroll-to-section works; no console errors.
  - Edit `bg-card` and Save: one changed line in `src/pages/DESIGN.md`. Rename `bg-card` → `bg-panel`, duplicate,
    then delete the copy: each writes the expected change.
  - `jay-stack validate` then reports the 3 components still using `{colors.bg-card}` as `DS-REF-BROKEN`.
  - Onsko's `DESIGN.md` was restored byte-identical (md5) afterwards.
- **Found live, and fixed with tests:** a map token's YAML snippet ran into the next key; the search box width; the
  rail highlight on card click; the contrast text color.

## Follow-up: every edit waits for Save (2026-12-13)

**yoav:** changing a group and pressing Enter saved `DESIGN.md`, while color, name and instruction edits needed the
explicit Save. That was the "structural ops save immediately" split from Implementation Results, and it was
inconsistent with the page's single **Save to DESIGN.md** and unsaved badge.

**Change:** rename / move, duplicate and delete are drafted too. `FileDraft.ops` holds them in order. `structuralFile`
shows them on the board before Save (pending value edits follow a rename, and a duplicate starts with the source's
pending edit). `nameProblem` checks names client-side against the post-op names, and Discard drops everything.
The server now applies **ops first, then value edits by the resulting names**. Each op's postcondition is checked
right after it, because a later op may reuse a name an earlier one freed. Tests: 439/439, 4 new
(client draft ops and the server's ops-then-values ordering).
