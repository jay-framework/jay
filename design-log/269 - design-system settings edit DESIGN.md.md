# 269 - Design-system settings edit DESIGN.md

**Status: [Implemented]**

## Decisions for the Implementer (TL;DR)

- **The settings page edits `DESIGN.md`, not the catalog.** "Save" writes changed token values into the `DESIGN.md`
  frontmatter they came from, then regenerates the add-menu catalog with the same function the `agentkit` handler uses.
  The catalog stays pure derived output (the DL#142 rule: `agentkit` overwrites, users never edit its output).
- **The editor model is design tokens, not add-menu items.** It's loaded from **every** `DESIGN.md` file:
  `{ designMdPath, kind, name, value }`, with typography split into `fontFamily` / `fontSize` / `fontWeight`. This
  removes the prompt-text regex parsing in `patch-add-menu-item.ts`.
- **Left panel "Design tokens": a tree grouped by `DESIGN.md` file path, then by token type** (Colors, Typography,
  Spacing, Rounded, Breakpoints, Animations, Components). Selecting a **file** opens its markdown body (the text
  instructions after the frontmatter) in an editable textarea. Selecting a **token** shows the **preview above the
  fields**.
- **Save writes both** token edits (scalars in the frontmatter) and instruction edits (the body, replaced whole; the
  frontmatter is untouched).
- **Write with the `yaml` package's Document API** (comment- and order-preserving), touching only the edited scalar.
  The markdown body is copied through unchanged unless the user edited it. Don't use js-yaml `dump`, which drops comments.
- **Editable kinds are unchanged:** color, spacing, rounded, typography (family/size/weight). Breakpoints, animations and
  components stay read-only. **Title editing is dropped**: the title is the token name, and renaming a token is a
  refactor (CSS, `{refs}`), not a settings edit.
- **Delete:** `saveDesignSystemAddMenuCatalog`, `loadDesignSystemAddMenuCatalog`, `patch-add-menu-item.ts` (and its
  test), and `dumpAddMenuCatalogYaml`.

## Background

DSV's AIditor settings page (aiditor DL#33) lets a designer tweak theme tokens. Today it edits the **generated catalog**:

- ✅ `lib/pages/settings/page.ts:260` loads items with `loadDesignSystemAddMenuCatalog`, which reads
  `agent-kit/aiditor/add-menu/design-system.generated.yaml`.
- ✅ `page.ts:212` / `:237` recover token values from each item's **prompt text** (`extractQuotedValue`,
  `extractTypographyFromPrompt`, `patch-add-menu-item.ts:36,46`) and rebuild the item.
- ✅ `page.ts:317` Save calls `saveDesignSystemAddMenuCatalog` (`settings-actions.ts:88`), which writes the items back to
  that same generated file.
- ✅ `generateDesignSystemAgentKit` (`generate-add-menu.ts`) rebuilds that file from `DESIGN.md` on every
  `jay-stack agent-kit`.

## Problem

1. **Edits are lost.** The next `jay-stack agent-kit` overwrites the catalog from `DESIGN.md`. It also violates the
   DL#142 rule: users never edit `agentkit` output.
2. **Edits don't change the design system.** Even before they're lost, they live only in add-menu prompts. The
   validators, the designer guide and the agent all read `DESIGN.md`, so the "theme" the user changed isn't the theme
   anything enforces.
3. **Fragile parsing.** Values come from regexes over generated prose. Any wording change in `add-menu-item-builders.ts`
   silently breaks the editor.
4. **Multiple `DESIGN.md` files are ambiguous.** ✅ `generate-add-menu.ts:82` dedups items by id, so the first file
   wins and tokens in later page-scoped `DESIGN.md` files can't be reached from the catalog at all.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                | Solves / constrains                                                                                                                                                                                                              |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DL#142 follow-up: overwrite rule                         | Constrains: the catalog is derived, so edits must go to the source.                                                                                                                                                              |
| `parseDesignMd` (`parse-design-md.ts`)                   | Read side exists: frontmatter → `DesignTokens`. It resolves `{refs}` in components only. The editor needs **raw** values (no resolution), which `yaml.parseDocument` gives directly.                                             |
| `findAllDesignMdFiles` (`design-md-files.ts`)            | Reuse: root `DESIGN.md` plus `src/pages/**/DESIGN.md`.                                                                                                                                                                           |
| `generateDesignSystemAgentKit`                           | Reuse as the regenerate step after Save. `regenerateDesignSystemAddMenu` (`settings-actions.ts:100`) already calls it.                                                                                                           |
| `yaml` 2.9.0 (in the monorepo; not yet a DSV dependency) | Document API keeps comments and key order on `setIn`. The onsko `DESIGN.md` frontmatter is commented (`# Backgrounds`, `# Text` …), so this matters. ⚠️ Verify that a round-trip of the onsko file changes only the edited line. |
| `aiditor:addMenuCatalogChanged` postMessage              | Keep: sent after regenerate, as today.                                                                                                                                                                                           |

**Null hypothesis (no new surface):** "Save" could just tell the user to edit `DESIGN.md` by hand. That's rejected
because the token editor is the point of the settings tab (aiditor DL#33). But the new surface is small: one load
query, one save action, and a YAML scalar writer. It replaces two actions and a parser.

## Questions and Answers

**Q1. Changing a token in `DESIGN.md` doesn't change the site's CSS, which may hardcode the old value or define its own
CSS variable. Should Save also update CSS?**
Proposed: **no.** `DESIGN.md` is the source; CSS drift then shows up as validator findings
(`design-tokens`/`token-matcher`), and the settings page's existing "Run analysis → Send to agent" flow fixes CSS.
Rewriting CSS from a settings form is a refactor tool, not a settings edit.
**A (yoav):** out of scope for this DL. It's a site validation issue: after a token change, the user or AIditor runs
the agent with an instruction to fix validations.

**Q2. Several `DESIGN.md` files: which one does an edit go to?**
Proposed: the editor lists tokens **grouped by file** (the category label from `categoryName`), and each edit carries its
`designMdPath`. No dedup in the editor; dedup stays a catalog concern only.
**A (yoav):** support multiple `DESIGN.md` files, grouped by file path.

**Q3. Values that are references (`{colors.primary}`) or non-string scalars (numbers)?**
Proposed: show the raw text and write back the raw text the user typed. Numbers stay numbers when the input parses as one
and the original node was a number. References are rare outside `components` (read-only).
**A (yoav):** ok.

**Q4. Keep title editing?**
Proposed: drop it (see TL;DR). Item titles are derived from token names.
**A (yoav):** ok.

**Q5 (yoav, UI feedback on the current page).** The preview should sit above the fields. The list should show design
tokens grouped by `DESIGN.md` file, then by token type. Selecting a file shows the file's text instructions and lets
you edit them.
**A:** adopted; see Design → Page.

## Design

```mermaid
sequenceDiagram
  participant P as Settings page
  participant A as DSV actions
  participant D as DESIGN.md
  participant C as design-system.generated.yaml
  P->>A: loadDesignSystemTokens()
  A->>D: parseDocument (each file)
  A-->>P: DesignMdFile[] (tokens + instructions)
  P->>A: saveDesignSystemTokens(edits)
  A->>D: setIn(kind, name[, field]) / replace body + write
  A->>C: generateDesignSystemAgentKit (overwrite)
  A-->>P: { saved, itemCount }
  P->>P: postMessage aiditor:addMenuCatalogChanged
```

**New module `lib/design-md-edit.ts`:**

```ts
export type EditableKind = 'color' | 'spacing' | 'rounded' | 'typography';
export interface DesignToken {
  designMdPath: string; // relative to project root
  kind: EditableKind | 'breakpoint' | 'animation' | 'component';
  name: string;
  value?: string; // color/spacing/rounded
  typography?: { fontFamily?: string; fontSize?: string; fontWeight?: string };
  editable: boolean;
}
export interface DesignMdFile {
  designMdPath: string; // tree group label
  label: string; // categoryName(): DESIGN.md `name`, else path
  instructions: string; // markdown body after the closing `---`
  tokens: DesignToken[]; // tree groups them by kind
}
export interface DesignMdEdit {
  designMdPath: string;
  tokens: TokenEdit[];
  instructions?: string; // replaces the body when present
}
export interface TokenEdit {
  kind: EditableKind;
  name: string;
  value?: string;
  typography?: Partial<Record<'fontFamily' | 'fontSize' | 'fontWeight', string>>;
}

export function readDesignMdFiles(projectRoot: string): DesignMdFile[];
/** Token edits via yaml Document setIn; instructions replace the body. Returns files written. Throws on unknown token. */
export function applyDesignMdEdits(projectRoot: string, edits: DesignMdEdit[]): string[];
```

Path mapping: `color` → `['colors', name]`, `spacing` → `['spacing', name]`, `rounded` → `['rounded', name]`,
`typography` → `['typography', name, field]`. Frontmatter is split with the same `^---\n…\n---` rule as
`extractFrontmatter`. The file is re-joined as `---\n<frontmatter>\n---` + body, where each part is either untouched
bytes or the edited text. A file without frontmatter has no tokens, but its instructions are still editable.

**Actions (`settings-actions.ts`):** `loadDesignSystemTokens` (query) and `saveDesignSystemTokens({ edits })` (action;
apply edits, then `generateDesignSystemAgentKit` with `force: true`, then return `{ files, itemCount, message }`). Both
are devOnly, like the current ones. The `plugin.yaml` action list is updated to match.

**Page (`pages/settings/page.ts` + jay-html):**

```text
 Design themes
 Edit the tokens and instructions in your DESIGN.md files. Save writes
 DESIGN.md and refreshes the Add Menu.
 [Save] [Discard] [Regenerate from DESIGN.md] [Validation tools]
+- Design tokens ----------+ +- Editor -----------------------------------+
| v DESIGN.md              | | (token selected)                           |
|   > Colors           24  | | +- Preview -------------------------------+ |
|   v Typography       12  | | | The quick brown fox                     | |
|       micro              | | +-----------------------------------------+ |
|     * social-icon        | | Font family [Poppins               ]       |
|       price              | | Font size   [18px                  ]       |
|   > Spacing           8  | | Font weight [400                   ]       |
| > src/pages/DESIGN.md    | |                                            |
|                          | | (file selected) Instructions [textarea]    |
+--------------------------+ +--------------------------------------------+
```

- **Tree:** file rows (`designMdPath`) → kind rows (label + count, collapsible) → token rows. Kinds with no tokens are
  hidden; read-only kinds show their tokens with the read-only note in the editor. A changed token/file gets a dirty
  marker.
- **File selected:** the editor shows `label`, the path, and an **Instructions** textarea bound to the body.
- **Token selected:** **Preview first**, then the fields (value, or family/size/weight). The preview is built with the
  existing `build*Item` from the draft value, as today.
- **Draft state:** a `Map<designMdPath, { tokens: Map<kind|name, TokenEdit>, instructions?: string }>`. Save sends only
  changed entries. Discard resets to the loaded files. The unsaved count covers tokens and instructions.
- **Copy:** the header text says Save writes `DESIGN.md` (no more "writes the generated yaml / regenerating overwrites
  manual edits"). "Regenerate from DESIGN.md" stays, for when `DESIGN.md` was edited outside the page.

## Scope pre-mortem

| Not handled                                                       | Decision                                                                                                    |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Adding or deleting tokens, renaming                               | Out of scope: edit `DESIGN.md` directly or ask the agent                                                    |
| Editing breakpoints, animations, components                       | Stay read-only (as today)                                                                                   |
| Updating CSS to match edited tokens                               | Out of scope (Q1): site validation; the user or AIditor runs the agent to fix validations                   |
| Markdown preview / rich editing of instructions                   | Plain textarea; the markdown is the source of truth                                                         |
| Concurrent edits (agent edits `DESIGN.md` while the page is open) | Save re-reads the file and applies setIn to the current document, so last write wins per scalar. Acceptable |

## Implementation Plan

1. Add `yaml` to DSV dependencies. `design-md-edit.ts` + `test/design-md-edit.test.ts` with fixture files
   `test/fixtures/settings-edit/` (input `DESIGN.md` with comments + body; expected output per edit; compare full file
   text with `toEqual`).
2. Actions: add `loadDesignSystemTokens` / `saveDesignSystemTokens`; delete the catalog load/save,
   `patch-add-menu-item.ts` (+ test) and `dumpAddMenuCatalogYaml`; update `plugin.yaml`, `tools.ts`.
3. Settings page: token model; tree grouped by file → kind; file selection edits instructions; preview above fields;
   drop title editing; new header copy.
4. Docs: `aiditor-settings-guide.md` already says "save to the source, then regenerate". Add DSV as the example.
5. `yarn confirm`. Then a live check on onsko: edit `bg-primary` in settings → `DESIGN.md` diff is one line, the catalog
   shows the new value, and comments are intact.

## Verification criteria

- Editing a color in settings changes exactly that scalar in the right `DESIGN.md`; the comments and markdown body are
  byte-identical.
- After Save, and again after a fresh `jay-stack agent-kit`, the catalog reflects the edit (it survives regeneration).
- A token that exists only in a page-scoped `DESIGN.md` is editable.
- Editing a file's instructions replaces only the body; the frontmatter (including comments) is byte-identical.
- The tree shows each `DESIGN.md` → token types → tokens, and the preview renders above the fields.

## Trade-offs

- Adds a `yaml` dependency next to js-yaml. Accepted: js-yaml can't round-trip comments, and `DESIGN.md` files are
  hand-written documents.
- Dropping title editing removes a feature. Accepted: a title that diverges from its token name is confusing, and it
  can't survive regeneration anyway.

## Implementation Results

**Files**

- `lib/design-md-edit.ts` — `readDesignMdFiles`, `applyDesignMdEdit` (one file's content), `applyDesignMdEdits`
  (project; writes files).
- `lib/pages/settings/design-token-draft.ts` — the page model: tree rows, draft, save payload, previews. Pure and
  browser-safe (it imports only types from `design-md-edit.ts`, which uses `fs`).
- `lib/settings-actions.ts` — `loadDesignSystemTokens` (query), `saveDesignSystemTokens` (action). `plugin.yaml` and
  `tools.ts` updated.
- `pages/settings/page.ts` + `page.jay-html` — tree (file → token type → token), file instructions textarea, preview
  above the fields, `Save (n)` button, new header copy.
- Deleted: `patch-add-menu-item.ts` (+ test), `loadDesignSystemAddMenuCatalog`, `saveDesignSystemAddMenuCatalog`,
  `dumpAddMenuCatalogYaml`.
- `aiditor-settings-guide.md` — DSV as the "save to the source, then regenerate" example.

**Tests:** DSV 350/350 (22 files). New: `test/design-md-edit.test.ts` (13, fixtures in `test/fixtures/settings-edit/`,
full-text `toEqual`) and `test/pages/settings/design-token-draft.test.ts` (8).

### Deviations

1. **Splice instead of `setIn` + `String(doc)`.** The `yaml` Document API locates the scalar (`doc.getIn(path, true)`),
   and the write replaces only that node's source range (`node.range[0..1]`). That makes "only the edited line changes"
   true by construction, which resolves the ⚠️ round-trip question in Prior Art: re-serializing the whole document can
   still reformat untouched lines. `setIn` + `String(doc)` is used only to **add** a typography field the token doesn't
   declare yet (a numeric value is written as a number).
2. **Quoting keeps the original style:** single/double-quoted stays so; a plain scalar is re-quoted by `yaml.stringify`
   only when needed (`#8` → `"#8"`). A number stays a number when the input is numeric (Q3); otherwise it becomes a
   string (`0` → `2px`).
3. **`DesignToken` additions:** `previewHtml` for read-only kinds (built server-side with the existing
   breakpoint/animation/component builders, so the preview still shows), and read-only `lineHeight` / `letterSpacing`
   in `typography` so the typography preview matches the catalog. Animation and component `value` is a one-line
   summary (`duration: 300ms; easing: ease`).
4. **Save validates before writing:** `applyDesignMdEdits` applies every edit in memory first and only accepts paths
   that `findAllDesignMdFiles` returns. An unknown token or a foreign path writes nothing.
5. **`categoryName`** in `generate-add-menu.ts` is exported and used for the file label.
6. **`.prettierignore`** excludes `test/fixtures/settings-edit/**/*.md`: prettier reformats YAML frontmatter in
   markdown, which would break the byte-exact fixtures.
7. **Preview timing:** the preview host lives inside `if="showTokenEditor"`, which the runtime creates lazily
   (`mkUpdateCondition`, `runtime/lib/element.ts:530`), and `exec$` on a ref without an element resolves to nothing
   (`node-reference.ts:208`). The preview write is deferred with `queueMicrotask` so it runs after the update has
   created the element.

### Not done

- **Live check on onsko** (Implementation Plan step 5) — needs the onsko project; not available in this environment.
  The byte-exact behavior is covered by the commented fixture (`input.DESIGN.md` → `expected-*.DESIGN.md`).

### PR #251 review fixes

A code review of the implementation found that a token save could corrupt `DESIGN.md` (reproduced against the PR code):
a long plain font stack was folded at 80 columns by `stringify` (the file no longer parsed), and a comma value spliced
into a `{ … }` map became an extra key. Fixes:

1. **Splice text** (`scalarSource`): plain values use `stringify(value, { lineWidth: 0 })` and fall back to a
   double-quoted scalar when the text would span lines or sits in a flow map and contains `,[]{}`. Block scalars are
   written double-quoted.
2. **Verify before writing** (`verifyEditedFrontmatter`): the edited frontmatter must parse with both readers (`yaml`
   and js-yaml via `parseDesignMd`), and every edited path must read back the edited value; otherwise it throws and
   nothing is written.
3. **One broken file doesn't break the page:** `readDesignMdFile` returns `{ tokens: [], error }` for invalid
   frontmatter (tree meta "invalid YAML"; the file editor says why and points to Replace…; its instructions stay
   editable). `generateDesignSystemAgentKit` skips such files and reports them in its message.
4. **Only plain values are editable:** aliases, nested maps and `{ref}`/non-map typography tokens are read-only with a
   `readOnlyReason`, so they can't fail a save.
5. **Edits typed during a save survive:** the reload after Save keeps draft entries that changed after the snapshot
   (`draftChangedSince`) instead of clearing the whole draft.
6. **Written-but-not-regenerated reads as saved:** `saveDesignSystemTokens` catches a regeneration failure after the
   files are written and returns a warning (`regenerated: false`) instead of throwing "Save failed".

Tests: DSV 383/383. 7 new (fixtures `shapes.DESIGN.md`, `invalid.DESIGN.md`, `expected-font-stack.DESIGN.md`,
`expected-flow-comma.DESIGN.md`). 6 of them fail on the pre-fix code. Fix 6 (the action) has no unit test; the
generator's skip path that triggers it is tested. Deferred from the review: duplicate frontmatter split in
`instructionsOf`, unbounded designmd.app response read, `url(...)` allowed by `safeCssValue`, repeated tree walks,
the `queueMicrotask` preview write.

### UI feedback (2026-12-13)

- **Save / Discard** moved to a footer at the lower right (Save rightmost). The header toolbar keeps **Regenerate from
  DESIGN.md** and **Validation**.
- **Validation** is a view, not a panel appended below the workspace: the button switches the page between the token
  workspace and the validation screen (Run analysis, Send to agent, report filling the height); its label becomes "Back
  to tokens". `showTokensView = !tokensLoading && !showAnalysisSection`.
