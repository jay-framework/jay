# Tabs

Switch between content panels with tab buttons. Pure CSS using a radio group, no component needed.

## Usage

```html
<div class="tabs">
  <fieldset class="tab-bar" jay-markdown="exclude">
    <legend class="visually-hidden">Product information</legend>
    <label class="tab-label">
      <input type="radio" name="product-tab" value="details" class="visually-hidden" checked />
      Details
    </label>
    <label class="tab-label">
      <input type="radio" name="product-tab" value="reviews" class="visually-hidden" />
      Reviews
    </label>
    <label class="tab-label">
      <input type="radio" name="product-tab" value="specs" class="visually-hidden" />
      Specs
    </label>
  </fieldset>

  <section class="panel panel-details" aria-labelledby="panel-details-title">
    <h3 id="panel-details-title" class="visually-hidden">Details</h3>
    <p>Product details go here...</p>
  </section>
  <section class="panel panel-reviews" aria-labelledby="panel-reviews-title">
    <h3 id="panel-reviews-title" class="visually-hidden">Reviews</h3>
    <p>Customer reviews go here...</p>
  </section>
  <section class="panel panel-specs" aria-labelledby="panel-specs-title">
    <h3 id="panel-specs-title" class="visually-hidden">Specs</h3>
    <p>Technical specifications go here...</p>
  </section>
</div>
```

## CSS

```css
.panel {
  display: none;
}

.tabs:has([value='details']:checked) .panel-details,
.tabs:has([value='reviews']:checked) .panel-reviews,
.tabs:has([value='specs']:checked) .panel-specs {
  display: block;
}

.tab-bar {
  display: flex;
  border: none;
  margin: 0;
  padding: 0;
}
.tab-label {
  cursor: pointer;
  padding: 8px 16px;
  border-bottom: 2px solid transparent;
}
.tab-label:has(input:checked) {
  border-bottom-color: #333;
  font-weight: bold;
}
.tab-label:has(input:focus-visible) {
  outline: 2px solid #333;
  outline-offset: 2px;
}

/* Hidden from sight, kept for keyboard and screen readers */
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
```

**How it works:** Each tab is a label wrapping its radio input, so clicking the label checks the radio. `.tabs:has(…:checked)` shows the matching panel. The inputs can sit anywhere inside `.tabs`. Unlike the `~` sibling selector, `:has()` does not tie the inputs' position to the panels.

## Accessibility

- **Keep the radios focusable.** Hide them with `.visually-hidden`, never with the `hidden` attribute or `display: none`. Those remove the radios from the keyboard, and then the tabs can only be switched with a mouse. A focusable radio group works natively: Tab focuses the group and arrow keys switch tabs. Show focus on the label (`:has(input:focus-visible)`), since the radio itself is invisible.
- **Name the group.** `<fieldset>` with a `<legend>` gives screen readers "Product information, radio group". A radio group is the honest role for this pattern. Do not add `role="tab"` / `role="tablist"` to labels: a tab must itself be focusable and support the tab keyboard model, and a label is neither.
- **Give every panel a heading.** The tab label sits only in the tab bar. Without a heading, a panel reached by heading navigation, read with CSS off, or quoted on its own has no title. Hide the heading with `.visually-hidden` when the tab bar already shows it. `aria-labelledby` makes the section a named region.
- **Leave the tab bar out of the page markdown.** Its labels are controls, and the panel headings already carry their titles. `jay-markdown="exclude"` drops it.

All panel content is in the DOM, so search engines, screen readers and the page markdown see every panel, each under its heading.
