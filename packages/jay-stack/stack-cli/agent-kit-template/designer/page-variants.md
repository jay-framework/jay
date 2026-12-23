# Page Variants

A page variant is another design for an existing page: a second `.jay-html` file in the same page folder. Use variants to try several designs for one page, compare them in the browser, then keep one.

```
src/pages/products/[slug]/
├── page.jay-contract
├── page.ts
├── page.jay-html        ← the page: /products/vase
├── page.b.jay-html      ← variant "b": /products/vase?_jay_page_variant=b
└── page.dark.jay-html   ← variant "dark": /products/vase?_jay_page_variant=dark
```

## Rules

- **File name:** `page.<name>.jay-html`, where `<name>` is lowercase letters, digits and dashes (`b`, `dark`, `hero-v2`). It goes next to an existing `page.jay-html`.
- **Same contract:** a variant shares the folder's `page.ts`, so it must bind the same page contract as `page.jay-html`:

  ```html
  <script type="application/jay-data" contract="./page.jay-contract"></script>
  ```

- **Same data, different markup:** a variant can lay out, style and omit the contract's data and refs however it likes. It cannot add data or refs that are not in the contract. A ref the variant omits is simply not wired.
- **Route-level metadata comes from `page.jay-html` only:** the static-override params in headless YAML bodies (see [routing.md](routing.md)) and `<meta name="jay-dev-only">` are read from `page.jay-html`. Keep them the same in every variant.
- **Dev server only:** production (`jay-stack build`) serves `page.jay-html` and ignores variants.

## Preview

Add `?_jay_page_variant=<name>` to the page URL in the dev server:

```
http://localhost:3000/products/vase                         ← page.jay-html
http://localhost:3000/products/vase?_jay_page_variant=b     ← page.b.jay-html
```

- The variant runs through all three phases (slow, fast, interactive) with the same `page.ts`. The param is removed before `page.ts` sees `props.query`.
- Editing the variant reloads the open tab, and the tab stays on the variant.
- An unknown name returns 404, and the response lists the variants that exist. Plugin routes have no variants, so the param returns 404 there.
- If the param is repeated, the last value wins.
- The page's markdown twin link keeps the param (`/products/vase.md?_jay_page_variant=b`), so it shows the variant's content.
- Links inside the page do not keep the param, so navigating away shows other pages' default designs.

## Select a variant

To make variant `b` the page, rename two files **in this order**:

```bash
mv page.jay-html page.a.jay-html      # 1. keep the current design as variant "a" (choose any free name)
mv page.b.jay-html page.jay-html      # 2. promote "b"
```

Running step 2 first overwrites the current design. No restart is needed: the dev server picks up both renames.

Delete variants you no longer need. They are inert in production, but `jay-stack validate` still checks them.

## Validation

`jay-stack validate` checks every variant:

| Rule                    | Level   | Fix                                                                        |
| ----------------------- | ------- | -------------------------------------------------------------------------- |
| `PAGE-VARIANT-NAME`     | error   | Rename to `page.<name>.jay-html` with a name matching `[a-z0-9][a-z0-9-]*` |
| `PAGE-VARIANT-CONTRACT` | error   | Bind the same `contract=` as `page.jay-html`                               |
| `PAGE-VARIANT-ORPHAN`   | warning | Add or restore `page.jay-html`, rename the variant to it, or delete it     |
