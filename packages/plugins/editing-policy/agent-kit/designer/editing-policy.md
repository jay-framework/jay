# Editing policy — marking parts of a page

How a designer/admin gives part of a page its own editing permissions (for setting up a policy). If
instead you are **editing within** a policy and got a `compare` report to act on, see
`handling-policy-feedback.md`.

The project's editing rules live in `jay-policy.md` at the project root. **Read it first** — its markdown
body is the authoritative guideline for what each role may change, and the rules in its frontmatter are
what the validator and the `compare` check enforce. Never guess the policy; open the file. (Authoring
that file and running the enforcement gate are dev-ops concerns — see the dev-ops editing-policy guide.)

## Marking a part with `jay-policy`

To give an element or a region its own permissions, add a `jay-policy="<name>"` attribute in the
`.jay-html` source, on **a plain element or a region tag**:

```html
<jay:card jay-policy="pricing-card" heading="Starter">...</jay:card>
<jay:card jay-policy="promo-card" heading="Sale">...</jay:card>
<p jay-policy="price-note">Prices exclude VAT.</p>
```

The policy can then target that part with a selector like `src/pages/page.jay-html#pricing-card`.

Rules of thumb:

- **The name is on the instance**, not the tag — two `<jay:card>` regions can have different
  permissions because they carry different `jay-policy` names.
- **Use a plain attribute, not `id`** — ids must be unique per document and break under `forEach`; a
  marked element may repeat (inside the same surrounding parts it forms one policy group governed alike).
- **The value is a static literal** — no bindings. The engine reads template source, not rendered output.
- **Add a marker to every part a policy may need to control separately.** If a part has no marker, it
  falls under the file's path rules — you cannot give it tighter or looser permissions later.
- **`jay-policy` never renders** and is never a component prop — it is read only by the editing-policy
  engine.

## Parts inside parts

A marked element inside another marked element **inherits** from it, like CSS. For each rule, the nearest
part that sets it wins: the element's own part, then the part around it, and last the rules of the file.

```html
<section jay-policy="legal">
  <h2>Terms</h2>
  <p jay-policy="legal-contact">Write to us.</p>
</section>
```

If the policy locks `#legal` (`edit: no`) and gives `#legal-contact` only `content: yes`, the text of the
`<p>` is editable, but its classes stay locked. A part without rules of its own takes everything from the
part around it. The marked tag itself (its classes, attributes and region props) belongs to its part.

## Working inside a part you own

With `design: yes` on a part you may change everything in it: text, structure, classes and CSS, but not scripts. You may also
add, remove and reorder marked elements in it, for example to let someone else edit one line:

```html
<section class="hero" jay-policy="hero">
  <h2>Summer sale</h2>
  <p jay-policy="editable-text">Until 1 September.</p>
</section>
```

- You can't remove or move the part itself, or add a marked element next to it. That needs `policy`.
- You can't remove a marked element that the policy restricts for you, or add one under a name that gives you
  more than the part does. That needs `policy` too.
- **Scope your CSS to the part**, and stop it before parts that are not yours. A rule without `@scope` reaches
  the whole page and needs `design` for the whole page:

```html
<style>
  @scope (.hero) to (.price) {
    h2 {
      color: navy;
    }
  }
</style>
```

## What `content` and `design` cover

- **`content`**: text; `src`, `srcset`, `alt` and `poster` of images and media; `href` of links; adding and
  removing content tags such as `<strong>`, `<em>`, `<li>` or `<p>` without classes; and `color`, `font-*`,
  `line-height` and `letter-spacing` as an inline style, if the value is a design token (or a `var(…)` of one).
- **`design`**: everything else in the page's markup and CSS, except `<script>`, which needs `code`. It includes
  `content`.
- **`code`**: also a `javascript:` or `vbscript:` address, such as in the `href` of a link, and `srcdoc`.
- **`design: designSystemOnly`**: adding regions of the design system as `jay-stack sync` writes them. Changing
  a region's markup or CSS after that needs `design: yes`. It includes `content` too.

## Changing a marker is itself governed

Outside a part you own, adding, removing, renaming, moving or reordering a `jay-policy` element is a `policy`
change and needs the `policy` right, also when other elements have the same name. A candidate cannot grant
itself rights by editing markers — rights always come from the baseline policy. The parts around an element
are also taken from the baseline: removing the marker of a locked part, or moving something out of it, does
not unlock what was inside.
