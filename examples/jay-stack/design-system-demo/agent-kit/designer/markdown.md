# Markdown Twins of Pages

Every page is also served as markdown, for AI agents and other tools that read text rather than HTML. Ask for it with `Accept: text/markdown`, or add `.md` to the URL:

| URL              | Markdown of |
| ---------------- | ----------- |
| `/about.md`      | `/about`    |
| `/index.md`      | `/`         |
| `/docs/index.md` | `/docs`     |

The markdown is rendered from the **same template and the same data** as the HTML. You do not write it separately. The response starts with frontmatter built from the page's `<title>`, `<meta name="description">` and `<link rel="canonical">`.

The framework adds `Vary: Accept`, a `Link` header and a `<link rel="alternate" type="text/markdown">` tag to every page. An unknown URL asked for as markdown returns your 404 page as markdown.

## What goes into the markdown

The markdown holds the page's **content**, not its chrome. Otherwise the menu, header and footer would repeat in every page's markdown. Selection follows the HTML landmarks:

| Element (outside `<main>`)                             | In the markdown                    |
| ------------------------------------------------------ | ---------------------------------- |
| `<main>`                                               | ✅ always                          |
| `<article>`                                            | ✅ always                          |
| `<aside jay-markdown="include">`                       | ✅                                 |
| `<aside jay-markdown="exclude">`                       | ❌                                 |
| `<aside>` (unmarked)                                   | ✅, and `jay-stack validate` warns |
| any element with `jay-markdown="include"`              | ✅                                 |
| everything else (`header`, `nav`, `footer`, wrappers…) | ❌                                 |

Inside a selected element, everything renders, including a `<header>` or `<nav>` that is part of the content, such as an article header or an in-page table of contents.

**A page with no `<main>` is emitted whole**, menu and footer included. `jay-stack validate` warns about this.

```html
<body>
  <div class="layout">
    <header><nav>…site menu…</nav></header>
    <!-- ❌ not in the markdown -->
    <main>
      <h1>{title}</h1>
      <!-- ✅ the page content -->
      <div class="promo" jay-markdown="exclude">Subscribe!</div>
      <!-- ❌ dropped even inside main -->
    </main>
    <aside jay-markdown="include">Related reading…</aside>
    <!-- ✅ editorial -->
    <aside jay-markdown="exclude">Ad slot</aside>
    <!-- ❌ promotional -->
    <footer>
      <div jay-markdown="include">Contact: hello@example.com</div>
      <!-- ✅ -->
    </footer>
  </div>
</body>
```

## `jay-markdown`

The attribute takes one of two values. It is read when the markdown is compiled and is removed from the HTML.

- `jay-markdown="include"` puts the element in the markdown wherever it is.
- `jay-markdown="exclude"` drops the element and everything inside it, including anything inside `<main>`.

Mark every `<aside>` outside `<main>`. Use `include` for editorial content (related reading, glossary, author bio) and `exclude` for promotional content (ads, newsletter sign-up, cross-sell). Any other value is a validation error.

## How elements become markdown

| jay-html                                           | markdown                              |
| -------------------------------------------------- | ------------------------------------- |
| `h1`–`h6`                                          | `#`–`######`                          |
| `p`, `div`, `section`, `article`                   | paragraphs / blocks                   |
| `a href`, `img alt src`                            | `[text](href)`, `![alt](src)`         |
| `ul` / `ol` / `li`                                 | `-` / `1.` lists                      |
| `strong`, `em`, `code`, `del`                      | `**…**`, `*…*`, `` `…` ``, `~~…~~`    |
| `pre > code class="language-x"`                    | fenced code block                     |
| `table`, `blockquote`, `hr`, `br`                  | GFM table, `>`, `---`, line break     |
| `script`, `style`, `svg`, `form`, `button`, inputs | dropped                               |
| `html-content` bindings                            | the value's `markdown`, else its HTML |

`if`, `forEach`, headless components and async data behave the same as in the HTML. Content that appears only after hydration (in the browser) is not in the markdown.

## Rules of thumb

- Give every page one `<main>`, and do not put it inside an `if` or a `forEach`. If `<main>` is not rendered, the markdown is empty.
- Use real semantic elements (`h1`–`h6`, `ul`, `table`, `a`), not styled `div`s. Better HTML gives better markdown.
- Rich content (CMS rich text, rendered markdown) should use `dataType: html-content` and supply a `markdown` form when it has one. See [Contract Authoring Guide](../contracts/GUIDE.md).

## Opting out

Set `site.markdown: false` in `.jay` to serve HTML only.
