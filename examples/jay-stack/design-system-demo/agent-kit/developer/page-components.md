# Page Components

A page component (`page.ts`) uses `makeJayStackComponent` to provide page-level data across rendering phases.

## Basic Page Component

```typescript
import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import type { PageContract } from './page.jay-contract';

export const page = makeJayStackComponent<PageContract>()
  .withSlowlyRender(async () => {
    return phaseOutput({ heroTitle: 'Welcome', heroSubtitle: 'Build something great' }, {});
  })
  .withFastRender(async () => {
    return phaseOutput({ featuredCount: 12 }, {});
  });
```

The export name must be `page` for page-level components.

## Where to import page types from

Both `page.jay-contract.d.ts` and `page.jay-html.d.ts` are generated next to your page (on `dev`/`build`).
They cover **different surfaces** — import from the right one:

- **Data types and runtime enum/variant _values_** (`PageContract`, `PageViewState`, `PageSlowViewState`,
  `PageFastViewState`, `PageRefs`, and any `enum` your contract declares) → import from **`./page.jay-contract`**.
  This mirrors how a component's `.ts` imports from its own `./X.jay-contract`. A runtime enum value
  (e.g. `Status.warning`) **must** come from here — importing it from `./page.jay-html` pulls the browser element
  module into server-side SSR and fails.
- **Composed refs that come from the template** — child-component refs, and DL#198 free refs like
  `refs.card.dismiss` — live only in `page.jay-html.d.ts`. Import them **type-only** from **`./page.jay-html`**
  (type-only so nothing is loaded at runtime):

  ```typescript
  import type { PageElementRefs } from './page.jay-html';
  ```

Rule of thumb: **data → `./page.jay-contract`; template/composed refs → `./page.jay-html` (type-only)**.
Do not import runtime values from `./page.jay-html`, and there is no `.generated` suffix.

## Page Component with Params

For dynamic routes, use `withLoadParams` and access params via props:

```typescript
export const page = makeJayStackComponent<ProductPageContract>()
  .withServices(PRODUCTS_DB)
  .withLoadParams(async function* (db) {
    const products = await db.getAll();
    yield products.map((p) => ({ slug: p.slug }));
  })
  .withSlowlyRender(async (props, db) => {
    const product = await db.getBySlug(props.slug);
    if (!product) return notFound('Product not found');
    return phaseOutput(
      { title: product.name, description: product.desc },
      { productId: product.id },
    );
  })
  // carryForward (the slow phase's output) is the 2nd positional arg — services follow it.
  .withFastRender(async (props, carryForward, db) => {
    const price = await db.getPrice(carryForward.productId);
    return phaseOutput({ price, inStock: price > 0 }, {});
  });
```

## Page Component with Interactive Phase

Add client-side interactivity:

```typescript
export const page = makeJayStackComponent<ProductPageContract>()
  .withServices(PRODUCTS_DB)
  .withSlowlyRender(async (props, db) => {
    // ... slow render
  })
  // With a slow phase, carryForward is the 2nd arg — the service (db) follows it.
  .withFastRender(async (props, carryForward, db) => {
    // ... fast render (use db for queries, carryForward for the slow phase's output)
  })
  // carryForward is the 4th positional arg: (props, refs, fastViewState, carryForward, ...contexts).
  .withInteractive(function ProductPage(props, refs, fastViewState, carryForward) {
    const [quantity, setQuantity] = createSignal(1);

    refs.addToCart.onClick(async () => {
      await addToCartAction({
        productId: carryForward.productId,
        quantity: quantity(),
      });
    });

    refs.quantityInput.exec$((input) => {
      input.addEventListener('change', (e) => {
        setQuantity(parseInt((e.target as HTMLInputElement).value));
      });
    });

    return {
      render: () => ({
        quantity: quantity(),
      }),
    };
  });
```

## DOM access in interactive phase

Reach rendered elements through **refs** only. Put overlays, panels, and lists in **jay-html**; drive them with ViewState from `.withInteractive`. Do not use `document.querySelector`, imperative `createElement` UI, or document-level drag listeners.

See [component-refs.md](component-refs.md#dom-access-rules-jay-stack-pages).

## Calling File Upload Actions

Actions created with `.withFiles()` accept browser `File` objects directly. Use `oninput` events on file inputs to drive signals, then pass them to the action:

```typescript
import { createSignal } from '@jay-framework/component';
import { uploadPhoto } from '../actions/upload.actions';

.withInteractive(function UploadPage(props, refs, fastViewState) {
    const [result, setResult] = createSignal('');
    const [selectedFile, setSelectedFile] = createSignal<File | undefined>(undefined);

    refs.fileInput.oninput(({ event }) => {
        setSelectedFile((event.target as HTMLInputElement).files?.[0]);
    });

    refs.uploadBtn.onclick(async () => {
        const file = selectedFile();
        if (!file) return;
        const res = await uploadPhoto({ caption: 'My photo', photo: file });
        setResult(res.message);
    });

    return {
        render: () => ({ result: result() }),
    };
})
```

No casting needed — browser `File` is assignable to `JayFile`.

## Combining with Headless Plugins

A page component handles page-level data. Plugin headless components handle their own data independently. Both render into the same page:

```
src/pages/products/[slug]/
├── page.jay-html          # Template: binds to both page + plugin data
├── page.jay-contract      # Page-level contract (title, breadcrumbs, etc.)
├── page.ts                # Page component
```

The jay-html template uses unprefixed bindings for page data and key-prefixed bindings for plugin data.

## Page data and refs inside a `<jay:X>` region

A region body binds the **region's** ViewState. Page data shown inside it is bound with `$parent.` by the
designer (`{$parent.stockLabel}`, `forEach="$parent.images"`) — nothing to wire in `page.ts`: when the page's
`render()` changes `stockLabel`, the region re-renders it.

A ref placed inside a region body that the region's contract does not declare is a **free ref**, reached
through the region ref:

```typescript
import type { PageElementRefs } from './page.jay-html';

.withInteractive((props, refs: PageElementRefs) => {
    const [stock, setStock] = createSignal(3);
    // <button ref="restock"> sits inside <jay:product-gallery ref="gallery">
    refs.gallery.restock.onclick(({ viewState }) => {
        // viewState is the GALLERY's ViewState (as for any free ref) — use page signals for page state
        setStock((s) => s + 1);
    });
    return { render: () => ({ stockLabel: `In Stock ${stock()}` }) };
});
```

`refs.restock` does not exist in that case (TypeScript reports it), even if the page contract declares
`restock` — the ref lives in the region. See
[designer/jay-html-components.md](../designer/jay-html-components.md#page-refs-inside-a-region-free-refs).

## Note on `.withClientDefaults()`

`withClientDefaults` is only needed when a headless component is used **inside a `forEach`** and new items can be added on the client (e.g., "Add Item" button). It provides initial ViewState for instances that don't exist during SSR.

You do NOT need it for:

- Components outside forEach — `withFastRender` provides SSR initial state
- Components inside a conditional (`if=`) — server data is computed for all discovered instances regardless of the condition's SSR value
- Static forEach where all items come from the server

## Builder API Reference

See the plugin [component-structure.md](../plugin/component-structure.md) for the full builder API: `.withProps()`, `.withServices()`, `.withContexts()`, phase rendering, and render results.

## State Hooks Reference

See [component-state.md](component-state.md) for `createSignal`, `createMemo`, `createEffect`, and other hooks used in the interactive phase.
