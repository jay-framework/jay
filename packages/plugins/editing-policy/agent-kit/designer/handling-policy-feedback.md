# Handling an editing-policy report

You edited a project that has an editing policy, and `editing-policy compare` produced a report. This
is how to read it and fix what it flags so your change can publish.

## The disposition (first line)

`# Policy comparison: PUBLISH | REVIEW | BLOCK`

| Disposition | Meaning                                                        | What to do                                                            |
| ----------- | -------------------------------------------------------------- | --------------------------------------------------------------------- |
| **PUBLISH** | nothing to fix                                                 | you're done                                                           |
| **REVIEW**  | allowed, but routes to a human admin (or has fixable findings) | fix any findings to reduce review scope; the rest is a human decision |
| **BLOCK**   | a hard violation                                               | you must change the candidate — it will not publish as-is             |

## Findings

Each finding is one violation:

```
### BLOCK — edit:no
`src/pages/page.jay-html#promo` · lines 21–23 · role `client` · selector `src/pages/**`
design change on src/pages/page.jay-html#promo, but that part is locked (edit: no)
Suggestion: Revert the change, or request an edit from a role that owns this part
```

- The backtick path is **where** (`path` or `path#section`); `#section` is a `jay-policy="…"`-marked part.
- `role` is one role even when you hold several: no role you hold allows the change, and this one comes
  closest to allowing it.
- `lines A–B` (when present) is the marked part's **line range in the candidate file** — go straight there. File-level changes (a whole new page, a `.ts`/`.css` edit) have no range.
- `ruleId` is **why** (`edit:no`, `code:no`, `design:designSystemOnly`, `create:from-template`, …).
- **Do what the `Suggestion:` line says.** It is written for you; the report can be fed back as your task.

## The common rules you'll hit, and how to satisfy them

- **`edit: no` (locked)** — this file/part is not yours to change. A part inside a locked part is locked too,
  unless the policy opens it. **Revert it.** Don't try to reword it;
  any change is blocked.
- **`design: designSystemOnly`** — you may **add** design-system regions exactly as `jay-stack sync` writes them,
  and plain elements with design-system **token** values. You may not re-theme or restructure an **existing**
  element, change a region's copy or its CSS, or add an `iframe`, `script` or `link`. Revert the change, or run
  `jay-stack sync` to bring a region back to its template.
- **`create: from-template`** — a new page/section must be **built from a template**: import one from the
  components templates folder with `template=` and flatten it (`jay-stack sync`). A hand-authored new
  page is rejected.
- **`content: no` / `design: no` / `code: no`** — that kind of change isn't allowed for your role here. Revert
  it, or move the work to a part/role that allows it. `code` covers every file that is not a page, a component's
  `.jay-html` or a stylesheet, also `package.json` and config. `design` covers CSS.
- **`code: no` or `code:unset` on a `.jay-html`** — you added, changed or removed a `<script>`, a `javascript:`
  address or a `srcdoc`. Revert it, or ask a developer.
- **A `css` change you can't make for the whole page** — wrap the rule in `@scope (.your-part)`, and add
  `to (.other-part)` if it contains a part that is not yours.
- **`design: no` on a `content` change** — you added a content tag or a text style. Only the existing text,
  images and links are yours here.
- **A finding that starts with "moving X → Y"** — a move needs the rights to remove the file at the old path and
  to add it at the new one. For a page these are `delete` and `create`. Keep the file where it is.
- **`policy`** — you changed `jay-policy.md`, or added, removed, moved or reordered an element with
  `jay-policy="…"`. Inside a part where you have `design: yes` that is usually allowed; elsewhere it needs the
  `policy` right. Revert it; permissions come from the baseline policy only.
- **`<rule>:unset` (denied by default)** — no rule grants this change for your role. Revert it, or ask
  the policy owner (dev-ops) to grant it.

## Changes that are NOT findings

A re-flatten of a region back to its current template (**`sync`**) and additions from the design system are allowed and won't appear as findings — they'll show only in the `## Changes` list. If your
intended change is missing from `## Findings`, it was allowed.

## The fix loop

1. Read each finding, apply its `Suggestion:` (revert, or redo it the allowed way).
2. Re-run `editing-policy compare` (or ask for it to be re-run).
3. Repeat until **PUBLISH**, or until only human-review items remain.

To set up marks/permissions on a page, see the designer editing-policy guide; the rules themselves live
in `jay-policy.md` (owned by dev-ops).
