# 264 - dynamic children mount propagation

**Status:** [Implemented]

## Decisions for the Implementer (TL;DR)

1. **Scope = every dynamic child of `dynamicElementNS`**: `forEach` (`mkUpdateCollection`), `conditional` (`mkUpdateCondition`, and `when`/async through it), `withData` (`mkUpdateWithData`), plus the hydrate `forEach` (`hydrateForEach`). Three bugs, one root shape: the enclosing element's mount/unmount does not reach the subtree.
2. **Each of these gets stable `mount` / `unmount` closures and its own closure boolean `isMounted`, starting `false`.** `mount()`: guard → `isMounted = true` → mount the current children. `unmount()`: guard → `isMounted = false` → unmount the current children. No new API, no new type, no signal.
3. **Gate only add/show: children added/shown while `isMounted === false` only get DOM insertion, not `mount()`.** Removal/hide **always** calls `unmount()`, mounted or not — never gated. Gating it would leak a `childComp` that self-mounted while the ancestor was unmounted (see limitation below): the removed item leaves `lastItemsList`, so no later ancestor unmount could reach it. The ungated call is harmless because every leaf it reaches is idempotent (Q7): the element-level `normalizeMount` and static children are _not_ guarded, but refs are a `Set`, components have their `isMounted` guard (DL #263) and the free-ref driver guards its teardown. `applyListChanges` takes the `isMounted` value as a third argument (used for adds only); conditional/withData test it inline on show only. **Known limitation:** a `childComp` _constructed_ inside an item/branch while the ancestor is unmounted still mounts itself at construction (own root context, `context.ts:389`; `component.ts:116` `isMounted = true`), so its effects run until it is removed/hidden or the next ancestor unmount. Not a regression; self-corrects because removals always unmount; out of scope (pre-mortem).
   3a. **One `applyListChanges`.** `hydrate.ts` has its own private copy (`hydrate.ts:720-738`, including its doc comment; called at `:613`). Export the `element.ts:437` version, import it in `hydrate.ts`, delete the copy, so the `isMounted` handling cannot drift.
4. **`isMounted` starts `false` — not `true`.** Every construction path is followed by an explicit mount from its owner (`withRootContext` `context.ts:389`, hydration roots `:423`/`:455`, conditional show, list item add, `childComp` via the component's root). The reason is **subtrees built while an ancestor is unmounted**: an item added while the root is unmounted, or a conditional branch first shown while it is unmounted, constructs a new subtree. The ancestor's gate only skips `mount()` on that subtree's _top_ element; any forEach/conditional/withData _inside_ the subtree runs its first `update` at construction, and with `isMounted = true` it would mount its own children right there — mounted descendants under an unmounted ancestor. With `false`, nothing inside the new subtree mounts until the ancestor's `mount()` reaches it. Starting at `true` does **not** cause a double mount on the normal path: the `if (isMounted) return` guard turns the owner's later `mount()` into a no-op. **Second, stronger reason — hydration:** adopted forEach items (and an adopted visible conditional child) are never "added"; the hydration root mount (`context.ts:423`/`:455`) is their only mount. With `true` the guard turns that mount into a no-op and they are never mounted (refs stay empty). Start-value discriminators (red against an `isMounted = true` variant, green with `false`): the two nested repro tests (which are also red today) and the existing `hydrate-for-each.test.ts` › `ref coordinates include both outer and inner trackBy values` (green today; expects 3 refs, gets 0 with `true`).
5. **Ordering inside `update`** is unchanged: DOM insert → (mount if mounted) → `update(item)`. Same as today's `applyListChanges` then `itemsList.forEach(update)` (`element.ts:499-500`).
6. **Repro tests are correct as written** (14 red, listed in Verification). Do not change their expectations.
7. **Behaviour change accepted**: components inside list items / nested conditionals now unmount (effect cleanups, reactive disabled) when an ancestor hides or unmounts. This is the documented intent of DL #08/#263; Q8.
8. **jay-feedback answer: neither** (justified below).

## Background

`dynamicElementNS` (`element.ts:721-780`) builds an element whose children may be dynamic. For each child it obtains a triple `[update, mount, unmount]` (`:743-748`), runs `update` once at construction (`:761`), and pushes `mount`/`unmount` into the element's lists **only if `mount !== noopMount`** (`:765-768`). The element's own `mount()`/`unmount()` (`:775-776`) is what parents call — the root (`context.ts:389`), a conditional showing it, a list adding it, a component mounting/unmounting it (DL #263).

## Problem

✅ **forEach** — `element.ts:461-462`:

```ts
let mount = () => lastItemsList.forEach((value, attach) => attach.mount);
let unmount = () => lastItemsList.forEach((value, attach) => attach.unmount);
```

The item functions are referenced, never called. Items are mounted only by `applyListChanges` on add (`:445`) and unmounted on remove (`:448`).

✅ **conditional / withData** — `element.ts:518-519` / `:554-555` declare `let mount = noopMount, unmount = noopMount`, reassign them inside `update` (`:531-532` / `:574-575`), and `return [update, mount, unmount]` (`:547`, `:599`) — **returning the current values**, i.e. `noopMount`. `dynamicElementNS` destructures the triple at `:743/:747` _before_ the first `update` (`:761`), so the reassignment never reaches it, and `:765` drops the child. The conditional's own show/hide does mount/unmount its child directly (`:536-543`), so only the _enclosing element's_ mount/unmount is lost.

✅ **when / async** — `mkWhenConditionBase` returns the conditional's triple (`element.ts:330`, `:369`): same bug, fixed by the conditional fix.

✅ **added-while-unmounted** — `applyListChanges` always calls `elem.mount()` (`:445`), conditional show always calls `childElement.mount()` (`:538`); so a child created while its ancestor is unmounted is mounted anyway. Once mount/unmount propagate, this becomes an inconsistency (mounted child under an unmounted parent) rather than a no-op.

Effects: after DL #263, `component.unmount()` reaches `element.unmount()`, but stops at the first dynamic child. Refs and child components inside list items, conditionals and withData stay mounted; `createEffect` cleanups of those child components never run; the DL #198 free-ref driver inside such a region is never torn down.

## Prior Art / Adjacent Mechanisms

- ✅ **DL #263** — component `mount()`/`unmount()` call `element.mount()/unmount()` directly behind a plain closure `isMounted` guard. This design applies the same pattern one level down. DL #263 Q3 explicitly deferred the forEach part to its own log (this one).
- ✅ **Hydrate forEach** (`hydrate.ts:569-578`) already _calls_ `elem.mount()`/`elem.unmount()` for existing items (filtered by `!== noopMount`), unlike `mkUpdateCollection` — but the closures themselves are unguarded (`hydrate.ts:571`/`:576`: no `isMounted` check), so this design adds the guard there too. Only the added-while-unmounted case is wrong (`hydrate.ts:613` calls hydrate's **own private copy** of `applyListChanges`, `hydrate.ts:720-738` including its doc comment — a duplicate of `element.ts:437`, not shared; this design dedupes it).
- ✅ **Hydrate conditional** (`hydrate.ts:443-448`) returns stable closures gated by `created && visible` — the model for the conditional fix. Its show path (`:429-431`) has the same added-while-unmounted issue; same gating applies.
- ✅ **childComp** (`element.ts:65-66`, `:93-94`) — the component's mount/unmount are in the element lists; the component is guarded (DL #263), so double calls are no-ops.
- ✅ **Refs** — `RefImpl.mount`/`unmount` (`node-reference.ts:322-326`) are a `Set` add/delete: double mount tolerated.
- ✅ **Free-ref driver** (`element.ts:75-88`) — idempotent guard for re-mounts already in place.
- ✅ **list-compare** — `listCompare` emits `ITEM_ADDED`/`ITEM_REMOVED`/move instructions consumed by `applyListChanges` (`element.ts:436-450`).

## Q&A (Socratic)

- **Q1: Does the collection need its own `isMounted`?** ✅ Yes. Without it, `applyListChanges` cannot know whether to mount a new item, and `mount()` cannot be guarded. The parent's state is not otherwise reachable from the child (no parent pointer on elements).
- **Q2: Removal/hide while unmounted?** ✅ DOM removal **and** `unmount()`, always — not gated. Usually the child is already unmounted and the call is a no-op: the dynamic-child guards and the idempotent leaves absorb it (Q7). But a `childComp` constructed while the ancestor is unmounted mounted itself (Q8); if removal skipped `unmount()`, the removed item would leave `lastItemsList` (or the hidden branch would stay running) and nothing would ever unmount it — a leak today's always-unmount code does not have. Tests: `should not re-mount an item removed while the enclosing element is unmounted`; `should unmount a self-mounting item child that is added and removed while the enclosing element is unmounted` (collection); `should unmount a self-mounting child shown and hidden while the enclosing element is unmounted` (conditional).
- **Q3: Ordering?** ✅ `mount()` mounts items in list order; `unmount()` in list order too (no ordering contract exists today; `normalizeMount` runs lists in order). Within `update`: insert DOM → mount (if mounted) → update — unchanged from today.
- **Q4: Initial value `true` or `false`?** ✅ `false`. Construction: `dynamicElementNS` runs the first `update` (`:761`) → initial items added with `isMounted === false` → DOM only. Then the owner mounts the whole element exactly once (`context.ts:389` for roots; conditional show `:538`; item add `:445`; hydrate roots `context.ts:423/:455`). Double mount is **not** the reason: with `true`, initial items would be mounted at add and the owner's `mount()` would hit the `if (isMounted) return` guard — still once. Nor is the normal show path: a branch shown while its ancestor is mounted is mounted by the show anyway. The reason is a subtree **constructed while an ancestor is unmounted** — an item added while the root is unmounted, or a branch first shown while it is unmounted. The gate (TL;DR 3) stops `mount()` on the subtree's top element only; a forEach/conditional/withData nested inside it runs its first `update` during construction and, starting at `true`, would mount its own children immediately, leaving mounted descendants under an unmounted ancestor. Starting at `false` they stay unmounted until the ancestor's `mount()` propagates down. Second reason, on the hydrate path: adopted items are never "added", so the hydration root mount (`context.ts:423`/`:455`) is their only mount — with `true` the guard would make it a no-op and adopted items would never mount (test: `hydrate-for-each.test.ts` › `ref coordinates include both outer and inner trackBy values`). Tests: `should not mount a nested forEach item of an item added while the root is unmounted` (collection), `should not mount a nested forEach item of a child shown while the enclosing element is unmounted` (conditional). ⚠️ Risk: a path that constructs an element and never calls `mount()` would now leave items unmounted (today they are mounted at add). Plan step 1 audits this; no such path found in `packages/runtime/runtime/lib` (all three root paths mount). The hydrate `_setGroup` insert path (`hydrate.ts` ~`:449`) inserts without mounting and relies on the root mount — consistent with starting `false`.
- **Q5: Nested conditional / forEach?** ✅ Works recursively: each level forwards to its current children, each child is an element whose `mount` reaches its own dynamic children. Tests: forEach in conditional, conditional in item.
- **Q6: Hydrate path?** ✅ `hydrateForEach` only needs `isMounted` + the `applyListChanges` argument (its mount/unmount already call items). `hydrateConditional` gets the same show/hide gating. Hydrate has no withData. Adopted items are mounted by the hydration root mount (`context.ts:423/:455`); with `isMounted` starting `false` nothing changes for them (they are never "added"). This is also why the start value must be `false`: with `true` the guarded `mount()` would turn that root mount into a no-op and the adopted items would never be mounted.
- **Q7: Double-mount tolerance?** ✅ The `isMounted` guard makes each dynamic child idempotent. The element-level `normalizeMount` and static children below it are **not** guarded — they forward every call. It is safe because every leaf they reach is idempotent: components are guarded (DL #263), refs are `Set`s, the free-ref driver guards its teardown. So a stray double call from an unforeseen path is harmless.
- **Q8: Behaviour-change risk — effects inside list items now stop when an ancestor hides?** ⚠️ Yes, intentionally. Today a child component inside a forEach item inside a hidden conditional keeps its reactive enabled and its effects running (e.g. a timer, a subscription) while invisible. After: cleanups run on hide, effects re-run on show, and prop updates queued while disabled flush on re-mount (DL #263 Q2). This matches what already happens to a child component placed _directly_ in a conditional (`element.ts:541-542`), so it removes an inconsistency rather than adding a new rule. ⚠️ Limit of the guarantee: it covers components that were already mounted when the ancestor hides/unmounts, and components that exist before an ancestor mount. A `childComp` _created_ (new item, first show) while the ancestor is unmounted self-mounts at construction (own `withRootContext`, `context.ts:389`; `component.ts:116`), so the ancestor's later `mount()` is a no-op for it and its effects run while the ancestor is unmounted, until its item is removed / branch hidden or the next ancestor unmount (both always unmount, Q2). Fixing that needs a component-level "construct unmounted" path (TL;DR 3, pre-mortem); not trivial, so documented, not fixed here. A component relying on running while hidden would be relying on a bug. Called out in the CHANGELOG `## Unreleased` entry.
- **Q9: Why not fix by making `dynamicElementNS` read the functions lazily (`() => mount()`)?** ❌ That fixes the noop capture for conditional/withData but not forEach (no call) and not added-while-unmounted (no state). Stable closures + `isMounted` fix all three with one pattern.

## Design

### `applyListChanges` (`element.ts:436`)

```ts
function applyListChanges<Item>(group, instructions, isMounted: boolean) {
  instructions.forEach((instruction) => {
    if (instruction.action === ITEM_ADDED) {
      group.ensureNode(instruction.elem.dom, instruction.pos);
      if (isMounted) instruction.elem.mount();
    } else if (instruction.action === ITEM_REMOVED) {
      group.removeNodeAt(instruction.pos);
      instruction.elem.unmount(); // always: may be a self-mounted childComp (Q2)
    } else group.moveNode(instruction.fromPos, instruction.pos);
  });
}
```

### `mkUpdateCollection` (`element.ts:455`) and `hydrateForEach` (`hydrate.ts:489`)

```ts
let isMounted = false;
const mount = () => {
  if (isMounted) return;
  isMounted = true;
  lastItemsList.forEach((_value, item) => item.mount());
};
const unmount = () => {
  if (!isMounted) return;
  isMounted = false;
  lastItemsList.forEach((_value, item) => item.unmount());
};
// in update: applyListChanges(group, instructions, isMounted);
```

Hydrate keeps its `!== noopMount` checks.

### `mkUpdateCondition` (`element.ts:514`), `mkUpdateWithData` (`:550`), `hydrateConditional` (`hydrate.ts:383`)

```ts
let isMounted = false;
const mount = () => {
  if (isMounted) return;
  isMounted = true;
  if (lastResult) childElement.mount();
};
const unmount = () => {
  if (!isMounted) return;
  isMounted = false;
  if (lastResult) childElement.unmount();
};
// show:  group.ensureNode(childElement.dom); if (isMounted) childElement.mount();
// hide:  group.removeNode(childElement.dom); childElement.unmount();   // always (Q2)
```

**Hide ordering is kept per site, not unified.** The conditional hides remove-then-unmount (as above); `mkUpdateWithData` today unmounts _before_ removing the DOM (`element.ts:592-593`) and keeps that order — hide stays ungated; only the show path gets `if (isMounted)`. Both orders are harmless (unmount touches no DOM position); changing it would be churn with no observable effect.

`mount`/`unmount` are declared with `const` and returned once; no reassignment. `hydrateConditional` gets the same guarded closures, with `created && visible` replacing `lastResult`. `mkWhenConditionBase` needs no change.

### `hydrate.ts` — dedupe `applyListChanges`

Export `applyListChanges` from `element.ts`, add it to the existing `from './element'` import in `hydrate.ts` (`:22-31`), delete `hydrate.ts:720-738` (including its doc comment), and call `applyListChanges(group, instructions, isMounted)` at `:613`.

## Examples

```ts
// ✅ after: hiding the conditional unmounts the item's child component
de('div', {}, [
  conditional(
    (vs) => vs.open,
    () =>
      de('ul', {}, [
        forEach(
          (vs) => vs.rows,
          (row) => e('li', {}, [childComp(Row, (r) => r, rowRef())]),
          'id',
        ),
      ]),
  ),
]);
// update({open:false, …}) → ul.unmount() → forEach.unmount() → li.unmount() → Row.unmount()
```

```ts
// ✅ after: an item added while unmounted waits for mount
el.unmount();
el.update({ rows: [a, b] }); // b inserted into DOM, not mounted
el.mount(); // a and b mounted
```

```ts
// ✅ after: removal while unmounted still unmounts (no leak of a self-mounted childComp)
el.unmount();
el.update({ rows: [a, b] }); // b's childComp self-mounts at construction (Q8 limitation)
el.update({ rows: [a] }); // b removed → b.unmount() called anyway → childComp unmounted
```

## Implementation Plan

1. Audit construct-without-mount (Q4 risk). In each of `packages/runtime/secure/lib`, `packages/runtime/jay-4-react/lib`, `packages/jay-stack/stack-client-runtime/lib`, run:
   - `grep -rnE "\b(dynamicElement|dynamicElementNS|adoptDynamicElement|adoptElement|hydrate[A-Z][A-Za-z]*)\(" <dir>` — element construction;
   - `grep -rnE "withRootContext|withHydrationRootContext|withHydrationChildContext|ConstructContext\." <dir>` — root owners;
   - `grep -rnE "mkUpdateCollection|applyListChanges|\.mount\(\)" <dir>` — direct list handling and explicit mounts.
     For every construction hit outside a root owner, confirm its owner calls `mount()`. **Record in Implementation Results, per package, the three greps' hit counts and the verdict per hit.** (The runtime lib itself was audited at review: all three root paths mount; the hydrate `_setGroup` insert path, `hydrate.ts` ~`:449`, inserts without mounting and relies on the root mount — consistent.)
2. `applyListChanges(group, instructions, isMounted)` in `element.ts`, exported — `isMounted` gates `ITEM_ADDED` only; `ITEM_REMOVED` always unmounts; delete hydrate's private copy (`hydrate.ts:720-738`, including its doc comment) and import the shared one; update both callers (`element.ts:499`, `hydrate.ts:613`).
   2a. Done at design time: `test/lib/probe-element.ts` probes carry `mountCount`/`unmountCount` (incremented on **every** call, alongside the kept `mounted` flag), used by the nested repro tests and the plain guard `should mount each initial item exactly once`. That guard passes for both start values (the `if (isMounted) return` guard absorbs the owner's mount) — it only protects against a future unguarded `mount()`; do not use it to justify `false`. **During implementation, verify the two nested repro tests go red against a temporary `isMounted = true` variant** (then restore `false`), to prove they discriminate the start value.
3. `mkUpdateCollection`, `hydrateForEach`: `isMounted` + stable guarded closures.
4. `mkUpdateCondition`, `mkUpdateWithData`, `hydrateConditional`: same; gate show on `isMounted`, keep hide ungated. `hydrateConditional` gets stable guarded closures with `created && visible` replacing `lastResult`.
5. Run the 14 repro tests (green) + full runtime/component/secure/jay-4-react/stack-client-runtime suites; `yarn confirm`.
6. CHANGELOG `## Unreleased` (runtime): behaviour note from Q8. No version bump.
7. Append Implementation Results; flip status to `[Implemented]` here and in `index.md`.

## Verification Criteria

Repro tests (red today, must turn green; expectations unchanged) — 14:

- `test/lib/collection-elements.test.ts` › `collection-element mount propagation (DL#264)`:
  `should unmount existing items when the enclosing element is unmounted`;
  `should unmount and re-mount items added after construction`;
  `should not mount an item added while the enclosing element is unmounted`;
  `nested in a conditional` › `should unmount items when the conditional holding the forEach hides`, `should unmount items of a forEach inside a conditional when the root unmounts`;
  `should unmount a conditional child inside an item when the root unmounts`;
  `should not mount a nested forEach item of an item added while the root is unmounted` (start-value discriminator, Q4).
- `test/lib/conditional-elements.test.ts` › `conditional mount propagation (DL#264)`: `should unmount and re-mount a visible child with the enclosing element`; `should not mount a child shown while the enclosing element is unmounted`; `should not mount a nested forEach item of a child shown while the enclosing element is unmounted` (start-value discriminator, Q4).
- `test/lib/with-data-elements.test.ts` › `withData mount propagation (DL#264)`: `should unmount and re-mount the withData child with the enclosing element`; `should not mount a withData child shown while the enclosing element is unmounted`.
- `test/lib/hydration/hydrate-for-each.test.ts` › `hydrateForEach mount propagation (DL#264)`: `should not mount an item added while the hydrated element is unmounted`.
- `test/lib/hydration/hydrate-conditional.test.ts` › `hydrateConditional mount propagation (DL#264)`: `should not mount a child shown while the hydrated element is unmounted`.

Recorded at design time (`yarn vitest run` in `packages/runtime/runtime`): **14 failed / 327 passed / 3 skipped** — the 14 failures are exactly the list above, each failing on its first "not mounted / unmounted" assertion. The two nested discriminators fail with inner `mountCount` 1 (expected 0).

Guards (green today, must stay green): `mounts existing items at construction`, `should re-mount existing items after an unmount → mount round-trip`, `should not re-mount an item removed while the enclosing element is unmounted`, `should mount each initial item exactly once` (counting probes; passes for either `isMounted` start value — a guard against an unguarded `mount()`, not a start-value test), and the B1 regression guards `collection-elements.test.ts` › `should unmount a self-mounting item child that is added and removed while the enclosing element is unmounted` and `conditional-elements.test.ts` › `should unmount a self-mounting child shown and hidden while the enclosing element is unmounted` (use `mkSelfMountingProbe`, which mounts at construction like a `childComp`). These are green on current code because removal/hide always unmount today; they would turn red if the fix gated removal/hide.

Start-value check during implementation: the two nested discriminators and `hydrate-for-each.test.ts` › `ref coordinates include both outer and inner trackBy values` must be red against a temporary `isMounted = true` variant (Plan 2a).

Also: all existing runtime (327 passing), component, secure, jay-4-react, stack-client-runtime tests green; `yarn confirm` green.

Should add during implementation: a real `childComp` inside a forEach item whose `createEffect` cleanup runs when the enclosing component unmounts (component package test, end-to-end through DL #263).

## Scope pre-mortem

- ⚠️ An owner that constructs without mounting (Q4) → items never mounted. Mitigated by Plan step 1.
- ⚠️ A component that relied on effects running while hidden (Q8) → now paused. Accepted; changelog note.
- ✅ Double mount/unmount from unforeseen paths → absorbed by the dynamic-child guards and the idempotent leaves (Q7); element-level `normalizeMount` itself is unguarded.
- ✅ Hydration adopted items → unaffected (mounted by root, never "added").
- ⚠️ **Out of scope — childComp constructed while ancestor unmounted** self-mounts at construction (TL;DR 3, Q8). Self-correcting: because removal/hide always unmount (Q2), it is unmounted when its item is removed / branch hidden, and the next ancestor unmount reaches it while it is still in the tree — it never leaks, it only runs early. Follow-up: a component construction path that starts unmounted and lets the owner mount it.
- ⚠️ **Out of scope — secure sandbox** (`packages/runtime/secure/lib/sandbox/sandbox-element.ts`). `sandboxForEach` (`:160-191`) always mounts added children and its mount/unmount are unguarded; `sandboxCondition` (`:201+`) starts `mounted = true` but already gates show/hide on `mounted`. It is a separate element model (sandbox elements, not `BaseJayElement` triples through `dynamicElementNS`), it has neither the noop-capture bug nor the uncalled-closure bug, and its mount state comes from the secure bridge, not the main-thread root. Follow-up log: gate `sandboxForEach` adds on a `mounted` flag. Its tests must stay green here.
- Out of scope: static `element()` children (`element.ts:680-700`) already forward via `!== noopMount` and need no change.

## jay-feedback

**Neither.** This is an internal runtime bug invisible in authored code — no pattern an agent should learn and no authoring mistake a `jay-stack validate` rule could catch. The fix is in the framework, covered by unit tests.

## Trade-offs

- **One flag per dynamic child** (a closure boolean) vs. threading parent mount state down: the flag is local, O(1), matches DL #263 and the hydrate conditional; threading would need a parent pointer elements don't have.
- **`isMounted = false` initially** keeps subtrees built while an ancestor is unmounted fully unmounted until that ancestor mounts, but depends on every owner mounting (Q4, Plan 1). The alternative (`true`) would not double-mount (the guard absorbs it) but would let nested dynamic children inside a newly added item / newly shown branch mount themselves at construction under an unmounted ancestor, and — worse — would turn the hydration root mount into a no-op, so adopted hydrated items would never mount.
- **Behaviour change** (Q8) is user-visible for components inside lists/nested conditionals, but aligns them with direct conditional children.

## Implementation Results

**Code** (`packages/runtime/runtime/lib`):

- `element.ts`: `applyListChanges(group, instructions, isMounted)` is exported, and `isMounted` gates `ITEM_ADDED` only. `mkUpdateCollection`, `mkUpdateCondition` and `mkUpdateWithData` get `let isMounted = false` plus stable `const` guarded `mount`/`unmount` closures, with no reassignment inside `update`. Show is gated with `if (isMounted)`. Hide and remove always unmount, and withData keeps its unmount-then-remove order.
- `hydrate.ts`: the private `applyListChanges` copy is deleted, including its doc comment, and the shared one is imported. The now-unused `ITEM_ADDED`/`ITEM_REMOVED`/`MatchResult` imports are dropped. `hydrateForEach` and `hydrateConditional` get `isMounted = false` with guarded closures, and the `hydrateConditional` show is gated.

**Design-phase text fixes** (round-5 review, made before coding): the hydration reason for the `false` start value is added to TL;DR 4, Q4, Q6 and Trade-offs. The third start-value test is listed. The element.ts line numbers are corrected and the hydrate copy range is made consistent. The `mkSelfMountingProbe` doc comment is corrected.

**Plan step 1 — owner audit** (hit counts for construct / root-owner / mount greps):

- `packages/runtime/secure/lib`: 0 / 0 / 7. All 7 hits are in `sandbox/sandbox-element.ts` and `sandbox/sandbox-refs.ts`. They belong to the separate sandbox element model (out of scope, pre-mortem) and none of them constructs runtime elements. One of them is a commented-out line. Verdict: unaffected.
- `packages/runtime/jay-4-react/lib`: 0 / 0 / 0. Verdict: unaffected.
- `packages/jay-stack/stack-client-runtime/lib`: 1 / 0 / 0. The one hit is `hydrate-composite-component.ts:145` `hydratePreRender(...)`. It is the compiler-generated hydrate pre-render, which builds under `withHydrationRootContext`, and that context mounts (`context.ts:455`). Verdict: owner mounts.
- No construct-without-mount path was found.

**Tests:**

- Pre-fix lib: runtime **14 failed / 327 passed / 3 skipped**, and the 14 failures are exactly the Verification list.
- After the fix: runtime **341 passed / 3 skipped (344)**.
- Start-value check (Plan 2a): all five sites were temporarily set to `isMounted = true`, then restored. Result: **3 failed / 338 passed**:
  - `collection-elements` › `should not mount a nested forEach item of an item added while the root is unmounted`: `expected 1 to be +0`
  - `conditional-elements` › `should not mount a nested forEach item of a child shown while the enclosing element is unmounted`: `expected 1 to be +0`
  - `hydrate-for-each` › `ref coordinates include both outer and inner trackBy values`: `expected +0 to be 3`
- New end-to-end test: `packages/runtime/component/test/component.test.ts` › `should clean up the effect of a child component in a forEach item when the parent unmounts`. A real `childComp` in a forEach item has its `createEffect` cleanup run on the parent's unmount and its effect re-run on mount. It is red against the pre-fix runtime build (`expected [] to deeply equal [ 'cleanup' ]`). After the fix, component passes **69/69**.
- `yarn confirm`: **green** (exit 0, no failing suite; type check included). Also run standalone: secure 106/106, jay-4-react 16/16, stack-client-runtime 35/35.

**Deviations:** none from the Design.

- CHANGELOG (Plan 6) was skipped: neither `packages/runtime/runtime` nor `packages/runtime/component` has a `CHANGELOG.md`. The Q8 behaviour note is kept in this log.
- No version bumps.
