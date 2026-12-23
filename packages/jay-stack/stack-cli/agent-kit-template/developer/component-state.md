# Component State Hooks

All hooks are used inside the interactive phase (the `withInteractive` constructor function). They provide reactive state management for client-side behavior.

## createSignal

Creates a reactive getter/setter pair:

```typescript
import { createSignal } from '@jay-framework/component';

const [count, setCount] = createSignal(0);

// Read
count(); // 0

// Write
setCount(5); // set to 5
setCount((n) => n + 1); // increment
```

Can initialize from a getter (reactive dependency):

```typescript
const [label, setLabel] = createSignal(() => 'Hello ' + props.name());
```

## createPatchableSignal

Creates a signal with JSON Patch support for fine-grained updates to complex objects:

```typescript
import { createPatchableSignal } from '@jay-framework/component';
import { REPLACE } from '@jay-framework/json-patch';

const [data, setData, patchData] = createPatchableSignal({
  label: 'Hello',
  count: 0,
  nested: { value: 42 },
});

// Patch a specific field
patchData({ op: REPLACE, path: ['label'], value: 'Updated' });

// Patch nested field
patchData({ op: REPLACE, path: ['nested', 'value'], value: 99 });
```

See [component-data.md](component-data.md) for more on immutable data and patching.

## createMemo

Creates a memoized computed value that recalculates only when dependencies change:

```typescript
import { createMemo } from '@jay-framework/component';

const fullName = createMemo(() => `${firstName()} ${lastName()}`);

// Read
fullName(); // recomputes only when firstName() or lastName() change
```

With initial value:

```typescript
const total = createMemo((prev) => prev + latestValue(), 0);
```

## createEffect

Registers a side effect that runs on mount and when dependencies change. Optional cleanup function:

```typescript
import { createEffect } from '@jay-framework/component';

createEffect(() => {
  const handler = () => setWindowWidth(window.innerWidth);
  window.addEventListener('resize', handler);
  return () => window.removeEventListener('resize', handler); // cleanup
});
```

Effects track reactive dependencies automatically:

```typescript
createEffect(() => {
  document.title = `${count()} items`; // reruns when count() changes
});
```

### Don't set signals from effects — derive them

- `createMemo` / `createEffect` run once per update, in creation order. Those **declared in the constructor** run in declaration order; the render is created after the constructor returns, so it runs after all of them. An effect that sets a signal read by a memo or effect declared **earlier** in the constructor (or by itself) is not seen by that reader in that update; the console shows `[jay reactive] reaction #i was re-triggered by reaction #j …`.
- A self-write such as `createEffect(() => setN(n() + 1))` warns too: the effect is both reader and writer, and it does not re-run for its own write.
- Create memos and effects in the constructor. A reaction created later — `createEffect`/`createMemo` inside an event handler or async callback, or `createSignal(() => …)` after construction — gets a higher index than the render, so when it writes a signal read by the render or by an earlier reaction, that write is dropped for the update and warned.
- Never call `createMemo` / `createSignal` / `createEffect` (or a helper that calls them) inside the returned `render` function. `render` runs on every update, outside the component context: the call throws (`Cannot read properties of undefined (reading 'reactive')`) and the component never renders. Create the memo in the constructor and put only its getter in the ViewState: `render: () => ({ total })`, not `render: () => ({ total: createMemo(...) })`.
- Prefer `createMemo` (or `createSignal(() => …)`) for any value computed from other signals. Use effects for side effects outside the reactive graph (DOM, timers, subscriptions); an effect that sets a signal from an external event callback (as in the resize example above) is fine, because the set happens outside the flush.

```typescript
// ❌ the memo is declared first and reads total; the effect below sets it — the memo stays stale
const label = createMemo(() => `Total: ${total()}`);
createEffect(() => setTotal(price() * qty()));

// ✅ derive
const total = createMemo(() => price() * qty());
const label = createMemo(() => `Total: ${total()}`);
```

Inside `createMemo`, use the `prev` argument, not the memo's own getter (reading it self-triggers and warns).

## createDerivedArray

Efficiently maps an array with smart caching. Only remaps items that actually changed:

```typescript
import { createDerivedArray } from '@jay-framework/component';

const displayItems = createDerivedArray(
  () => products(),
  (item, index, length) => ({
    name: item().name,
    displayPrice: formatPrice(item().price),
    isLast: index() === length() - 1,
  }),
);

// Read the mapped array
displayItems();
```

Key optimizations:

- Reuses mapped items when the source item hasn't changed
- Only tracks `index()` and `length()` if you actually call them
- Uses object identity (not deep equality) for cache hits

## createEvent

Creates an event emitter for component-to-parent communication:

```typescript
import { createEvent } from '@jay-framework/component';

const onChange = createEvent<{ value: number }>((emitter) => {
  emitter.emit({ value: count() });
});
```

## useReactive

Gets the current reactive context for advanced use cases:

```typescript
import { useReactive } from '@jay-framework/component';

const reactive = useReactive();
```

Most components won't need this — prefer the higher-level hooks above.
