# 263 - component mount reactivity

**Status:** [Implemented]

## Decisions for the Implementer (TL;DR)

1. **Drop the `mkMounts` mount reaction** (`packages/runtime/component/lib/component.ts:115-118`). Call `element.mount()` / `element.unmount()` **directly** from the component's `mount()` / `unmount()`, guarded by a plain closure boolean `isMounted` (not a signal read). Exact code in Design. No new API, no new type.
2. **Why not just `mounted()`** (the one-token fix, the round-1 plan): measured in a throwaway experiment (Q7) — once the reaction reads `mounted()`, a child component's effects that flush _inside_ it and read a context signal pair the **parent's** mount reaction to that context (`reactive.ts:87-100`, no `break` for other reactives). A later context change then re-runs the parent's `element.mount()` while mounted. The direct call has no running reaction, so nothing is paired.
3. **Order inside `mount()` / `unmount()`** (same as the fixed reaction would have produced, Q2/Q5):
   - `mount()`: guard → `isMounted = true` → `enable()` (flushes queued updates) → `batchReactions(setMounted(true))` (effects re-run) → `element.mount()`.
   - `unmount()`: guard → `isMounted = false` → `batchReactions(setMounted(false))` (effect cleanups) → `element.unmount()` → `disable()`.
4. **The guard is required**: without the reaction there is no setter-equality skip (`reactive.ts:73-77`), so `mount()` while mounted / `unmount()` while unmounted must return early. This keeps the green guard test (`component.test.ts:507`) green.
5. **Construction double-mount goes away** as a side effect: the reaction's first run (the second `element.mount()` at construction) no longer exists; only `withRootContext` mounts (`context.ts:389`, `:423`, `:455`). `isMounted` starts `true`. Update the now-stale comment at `element.ts:76-78`; keep the free-ref guard `:79` (still guards parent-driven re-mounts).
6. **Repro tests are correct as written** — do not change them (`component.test.ts:457-512`). Add two tests (Plan).
7. **Out of scope (final):** `mkUpdateCollection` mount/unmount never invoke the item functions (`element.ts:461-462`). Own future design log + repro test (Q3).
8. **jay-feedback answer: neither** (justified below).

## Background

A Jay component owns a `mountedSignal` (`component.ts:150`, created `true`) and exposes `mount()` / `unmount()` on its public API (`component.ts:228-229`). The intent (DL #08) is that unmounting a component (a) stops its reactive (`reactive.disable()`), (b) runs `createEffect` cleanups, and (c) unmounts its element tree, which in turn unmounts refs and child components.

## Problem

```ts
// component.ts:113-118
const [mounted, setMounted] = componentContext.mountedSignal;
componentContext.reactive.createReaction(() => {
  if (mounted)
    element.mount(); // `mounted` is the getter function → always truthy
  else element.unmount();
});
```

✅ The reaction never calls the getter, so it registers no dependency. It runs exactly once at creation (calling `element.mount()`), and never again. `component.unmount()` / `mount()` flip the signal but never reach `element.unmount()` / `element.mount()`.

Effects: element-level unmounts never fire when a component is unmounted — ref unmounts, child components' `unmount` (`element.ts:65-66`), and the DL #198 free-ref driver teardown (`element.ts:85-88`) leak. Repro: `component.test.ts:494` and `:500` are red; `:507` is a green guard.

## Prior Art / Adjacent Mechanisms

- ✅ `createEffect` (`hooks.ts:30-41`) reads `mounted()` in its own reaction and runs cleanup on unmount / effect on re-mount. It stays the consumer of `mountedSignal`; this fix keeps setting the signal.
- ✅ Conditional (`element.ts:515-547`) and the hydrate analogs (`hydrate.ts:429-447`, `:571-576`) mount/unmount children by **direct calls** guarded by plain closure state (`lastResult` / `visible`), not by reactions. The fix follows this pattern.
- ✅ Child component composition: `childComp` puts `childComp.mount` / `childComp.unmount` into the element's mount/unmount lists (`element.ts:65-66, 93-94`) — parent element unmount → child `unmount()` → child element unmount. Recursive.
- ✅ Root mount at construction: `context.ts:389` (`element.mount()` inside `withRootContext`), also `:423`, `:455` for hydration paths.
- ✅ Pairing (`reactive.ts:87-100`, `:56-67`, `:124-126`): a getter of reactive R called while reactions of _other_ reactives are on the running stack adds **every** such reaction to R's paired set and keeps walking (it `break`s only at R's own reaction). A paired reaction is triggered on change only if its reactive `enablePairing(R)` — which components do for every used/provided context (`component.ts:172-185`).

## Q&A (Socratic)

- **Q1: In `unmount()`, do effect cleanups run before the reactive is disabled?** ✅ Yes. `batchReactions(setMounted(false))` flushes in its `finally` (`reactive.ts:136-147`) while `disabled` is still `false` (`flush` bails only when disabled, `:178`). Then `element.unmount()`, then `disable()` (`:205`).
- **Q2: In `mount()` after unmount, are pending updates applied before the element mounts?** ✅ `enable()` clears `disabled` and flushes anything queued while disabled (e.g. prop updates → render reaction → `element.update`) (`:200-203`); `batchReactions(setMounted(true))` re-runs effects; then `element.mount()`. Order: update → effects → mount, i.e. DOM is fresh before refs/children mount. Note: the `enable()` flush can show a conditional child (`element.ts:536-539` calls `childElement.mount()` when the condition turns true), so that child component is mounted once by the flush and again when `element.mount()` reaches it through the conditional's mount (`element.ts:531`). The second call is a no-op: the child component's own `isMounted` guard returns early (Design), and refs tolerate a double mount (`RefImpl.mount` is `parentCollection.addRef`, a `Set` add, `node-reference.ts:322-324`).
- **Q3: forEach `mount`/`unmount` (`element.ts:461-462`) are no-ops. Fix here?** ✅ **Decided (design review round 1): separate.** Own future design log and repro test; nothing here touches `element.ts:461-462`.
- **Q4: Construction mounts?** ✅ Today the element is mounted twice at construction (`withRootContext`, then the reaction's first run). With the reaction removed, it is mounted once, by `withRootContext`. All three root paths call `element.mount()` (`context.ts:389, 423, 455`), so no component loses its initial mount. Mounting once instead of twice is strictly the documented intent (the double mount was only _tolerated_, `element.ts:76-78`).
- **Q5: Effects vs element order?** ✅ Effects run inside the `batchReactions` flush; `element.mount()`/`unmount()` runs after it. So unmount: effect cleanups → element unmount; re-mount: effects → element mount. Same as the reaction design (reactions flush in creation order, `reactive.ts:181-183`, and effects are created before the mount reaction).
- **Q6: Could anything depend on element.unmount _not_ being called?** See callers below — none found.
- **Q7: Why not keep the reaction and read `mounted()`?** ❌ **Measured, not just traced.** Throwaway vitest experiment (in `packages/runtime/reactive/test/`, deleted after; no lib change). Setup: context reactive `ctx` with signal `theme`; child and parent reactives both `enablePairing(ctx)`; each with an `mkMounts` replica; the child has an effect-like reaction reading `mounted()` and `theme()`; the parent's element mount/unmount call the child's mount/unmount. Steps: `parent.unmount(); parent.mount();` then `ctx.batchReactions(() => setTheme('dark'))`.

  | Variant                                       | Calls on context change                    |                                                  |
  | --------------------------------------------- | ------------------------------------------ | ------------------------------------------------ |
  | reaction reading `mounted()`                  | `child-effect:dark`, **`parent-el-mount`** | ❌ parent element re-mounted by a context change |
  | direct call + `isMounted` guard (this design) | `child-effect:dark`                        | ✅                                               |

  Mechanism: during the parent's mount reaction, `element.mount()` → `childComp.mount()` → child flush → child effect reads `theme()`; the getter pairs the child reaction **and** the parent's mount reaction (`reactive.ts:95-98`). Every context change afterwards re-runs the parent's `element.mount()`. It would be "harmless" only if every mount callback were idempotent (ref `addRef` is a `Set` add + same-listener `addEventListener`; the free-ref driver has an explicit guard `element.ts:79`), but that is a guarantee by convention over every current and future mount callback, plus wasted work on each context change. The reactive package has no `untrack`/`peek`, and adding one is a new API. Direct calls remove the dependency structurally.

- **Q8: Does the direct call read any getter?** ✅ No — the guard is a plain `let isMounted` boolean. Reading `mounted()` in the guard would itself pair any caller's running reaction (e.g. a parent render reaction driving a conditional child) to the child reactive; harmless (not `enablePairing`'d) but avoided.
- **Q9: Does the direct call change anything when `mount()`/`unmount()` is called from inside another reactive's reaction** (conditional `childElement.mount()` in the parent render reaction)? ✅ Child effect flushes there already happen today (the signal setter runs inside the child's `batchReactions`); the fix adds only `element.mount()/unmount()` calls, which read no getters (ref mount: `node-reference.ts:60-74, 322-327`; conditional closures: plain variables). No new pairing.

## Callers that may rely on current behaviour

| Caller                                                                                             | Usage                                          | Impact of fix                                                                                                                                 |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| runtime `childComp` (`element.ts:65-94`)                                                           | composes `childComp.mount/unmount`             | ✅ Now actually propagates to child elements — intended. Free-ref driver teardown (`:85-88`) now runs; re-mount re-drives once (guard `:79`). |
| conditional (`element.ts:515-547`, `hydrate.ts:429-447`)                                           | calls `childElement.unmount()` on hide         | ✅ A component child's `unmount` now reaches its inner tree. Intended.                                                                        |
| forEach (`element.ts:461-462`)                                                                     | no-op mount/unmount                            | Unchanged (Q3).                                                                                                                               |
| secure sandbox (`secure/lib/sandbox/sandbox-element.ts:46-59, 160-213`; `sandbox-refs.ts:480-481`) | calls `childComp.mount()/unmount()`            | ✅ Gains real element unmount. ⚠️ Assumed safe — run `packages/runtime/secure` tests.                                                         |
| jay-4-react (`jay-4-react/lib/jay4react.ts:102-103`)                                               | no-op element `mount/unmount`                  | ✅ No behaviour change.                                                                                                                       |
| hooks `createEffect` (`hooks.ts:30-41`)                                                            | own reaction on `mounted()`                    | ✅ Signal still set in the same order; unchanged.                                                                                             |
| `context-api.ts:35`                                                                                | own `mountedSignal`, no `mkMounts`             | ✅ Not affected.                                                                                                                              |
| jay-stack client runtime (`jay-stack/stack-client-runtime/lib`)                                    | no direct `mount`/`unmount` calls found (grep) | ⚠️ Assumed unaffected; covered by its test suite.                                                                                             |

## Design

Replace `mkMounts` (`component.ts:109-128`) with:

```ts
function mkMounts(
  componentContext: ComponentContext,
  element: JayElement<any, any>,
): [MountFunc, MountFunc] {
  const [, setMounted] = componentContext.mountedSignal;
  // Plain boolean, not mounted(): reading a signal here would pair the caller's running reaction.
  // The element was already mounted at construction by withRootContext.
  let isMounted = true;

  const mount = () => {
    if (isMounted) return;
    isMounted = true;
    componentContext.reactive.enable();
    componentContext.reactive.batchReactions(() => setMounted(true));
    element.mount();
  };
  const unmount = () => {
    if (!isMounted) return;
    isMounted = false;
    componentContext.reactive.batchReactions(() => setMounted(false));
    element.unmount();
    componentContext.reactive.disable();
  };
  return [mount, unmount];
}
```

`isMounted` is set before the work so a re-entrant call (a child's lifecycle calling back into the parent) is a no-op.

Also update the comment at `element.ts:76-78` (it states mkMounts mounts a second time at construction; after this change the guard protects against parent-driven re-mounts, e.g. sandbox `childComp.mount()` while already mounted is now a no-op, but conditional/hydrate paths may still call the element mount directly).

**Null hypothesis:** the minimal one-token fix (`mounted()`) was the round-1 plan. Rejected on evidence (Q7): it makes the parent's element mount depend on whatever its children's synchronous flush reads, which is reachable for any parent/child sharing a context. The direct call is ~the same size, has no hidden dependency, and matches the conditional/hydrate pattern. `mountedSignal` remains the single source of truth for `createEffect`; the closure boolean only gates the imperative calls. Also rejected: adding an `untrack` primitive (new API, not needed); keeping the construction double mount (it only existed as the reaction's first run).

## Examples

```ts
// ❌ Before — `mounted` is the getter function, always truthy; the reaction runs once.
componentContext.reactive.createReaction(() => {
  if (mounted) element.mount();
  else element.unmount();
});

// ❌ Rejected — reads mounted(), but children's flush runs inside this reaction and
// pairs it to their contexts: a context change re-runs element.mount() (Q7).
componentContext.reactive.createReaction(() => {
  if (mounted()) element.mount();
  else element.unmount();
});

// ✅ After — imperative, guarded, no running reaction (Design).
const unmount = () => {
  if (!isMounted) return;
  isMounted = false;
  componentContext.reactive.batchReactions(() => setMounted(false));
  element.unmount();
  componentContext.reactive.disable();
};
```

User-visible effect:

```ts
const parent = Parent({}); // Parent renders a child component <Child/>
parent.unmount();
// ❌ Before: Child's element.unmount() never runs; refs stay in collections, free-ref driver not torn down.
// ✅ After: parent element unmount → childComp.unmount() → Child's element.unmount().
parent.mount();
// ✅ After: Child mounted again (refs re-added, driver re-driven once).
setThemeInSharedContext('dark');
// ✅ After: Child's effects re-run; Parent's element is NOT re-mounted.
```

## Implementation Plan

1. Replace `mkMounts` in `packages/runtime/component/lib/component.ts` as in Design; update the comment at `packages/runtime/runtime/lib/element.ts:76-78`.
2. Add to `component.test.ts` › `mount reactivity` (expected values = correct behaviour; write them first and confirm they are red — for test b, red against the `mounted()` variant, see below):
   a. **"should unmount a nested child component when the parent component unmounts"** — parent component whose element contains a child component (via `childComp`); spy on the child's inner element by building the child with `makeJayComponent(renderRecordingLifecycle(childCalls), LabelComponent)` — reusing the `renderRecordingLifecycle` helper of the `mount reactivity` describe (`component.test.ts:466`), which wraps the rendered element's `mount`/`unmount` to push `'mount'`/`'unmount'` into `childCalls`; clear `childCalls` after construction; `parent.unmount()` calls the child's inner unmount once, `parent.mount()` calls its inner mount once.
   b. **"should not re-mount the parent element when a shared context changes"** — a reactive context (`createReactiveContext`, `context-api.ts`) provided above both; the parent declares it as a context marker (so `component.ts:173-174` calls `useContext` + `enablePairing` on its reactive) and the child consumes the same context; the child has a `createEffect` reading a signal of that context — this is what creates the pairing (the context getter pairs its reader with the parent's reactive, `reactive.ts:95-98`); record the parent's inner element mount calls; `parent.unmount(); parent.mount();` reset the record, change the context signal and flush; expect the child effect re-ran and the parent's inner element mount was called **0** times. **Non-vacuity check (required):** before the final fix, implement the `if (mounted())` reaction variant (Q7) temporarily and confirm this test goes **red** (parent inner mount called ≥1 time); record that red run in Implementation Results, then apply the direct-call fix and confirm it goes green. A test that is green against both variants is not exercising the pairing and must be reworked.
3. `cd packages/runtime/component && yarn vitest run` — 5 `mount reactivity` tests green, rest unchanged.
4. Run the affected package suites (Verification Criteria); then `yarn confirm` at repo root.
5. Append Implementation Results; flip status to `[Implemented]` here and in `index.md`.

## Verification Criteria

- `component.test.ts › mount reactivity`: 5/5 green (2 previously red now green, guard `:507` still green, nested-child and shared-context tests green).
- Each package suite passes with no new failures against the baseline below; `yarn confirm` passes at repo root.

| Package                        | Command (from `packages/`)                             | Baseline 2026-12-06, before the fix                    |
| ------------------------------ | ------------------------------------------------------ | ------------------------------------------------------ |
| runtime/component              | `cd runtime/component && yarn vitest run`              | 62/64 — the 2 red are the repro tests (`:494`, `:500`) |
| runtime/runtime                | `cd runtime/runtime && yarn vitest run`                | 321/324 (3 skipped)                                    |
| runtime/secure                 | `cd runtime/secure && yarn vitest run`                 | 106/106                                                |
| runtime/jay-4-react            | `cd runtime/jay-4-react && yarn vitest run`            | 16/16                                                  |
| jay-stack/stack-client-runtime | `cd jay-stack/stack-client-runtime && yarn vitest run` | 35/35                                                  |

## Scope pre-mortem

"It shipped and broke something" — most likely causes:

- A test or caller counting construction mounts (now 1, was 2) → run suites; the repro helper already resets the record after construction.
- A sandbox (secure) path that unmounts a component and later reuses refs assuming they were still mounted → covered by secure tests.
- Free-ref driver after unmount/re-mount: torn down at unmount, re-driven once at mount (guard `element.ts:79`).
- Context-driven parent re-mount (the `mounted()` variant's failure, Q7) → structurally absent; locked by test 2b.
- forEach children still not unmounting may look like a regression → Q3, handled separately.

## jay-feedback

**Neither.** Internal runtime bug; no app-author pattern changes, so nothing for an agent-kit guide to teach. A `jay-stack validate` rule checks user projects, not framework internals; the regression is locked by the unit tests instead.

## Trade-offs

- Small diff; removes a hidden reactive dependency instead of documenting it; follows the conditional/hydrate imperative pattern.
- Two pieces of mount state (signal for effects, boolean for the imperative guard), always set together in one function.
- Construction mounts once instead of twice — a behaviour change, but toward the documented intent.
- Makes the forEach no-op newly observable in principle; deferred deliberately.

## Implementation Results

Implemented 2026-12-06 per the Implementation Plan.

- `packages/runtime/component/lib/component.ts` — `mkMounts` replaced as in Design.
- `packages/runtime/runtime/lib/element.ts` — free-ref guard comment updated (no longer mentions a construction double mount; the guard now covers direct element re-mounts by conditional/hydrate paths). Guard kept.
- `packages/runtime/component/test/component.test.ts` › `mount reactivity` — added 2a (nested child unmount/re-mount, a hand-made parent element hosting the child via `childComp`) and 2b (shared context does not re-mount the parent; asserts only on the parent's element mount calls).

### Deviations

1. **Minor — `unmount()` uses `try/finally`** (from review): `disable()` runs even if the effect cleanups or `element.unmount()` throw, so a failing unmount never leaves the reactive enabled.
2. **Test 2b changes the context through a plain context function** (`changeTheme`), not the raw signal setter. The reactive-context proxy runs plain functions inside `batchReactions` (`context-api.ts`), which flushes synchronously; a raw setter outside a batch schedules an async auto-batch, so the assertion would run before the flush. This is how app code changes a context, so it matches real usage.

### Non-vacuity check (2b)

With the rejected `if (mounted())` reaction variant temporarily in `mkMounts`:

```
× should not re-mount the parent element when a shared context changes
AssertionError: expected [ 'mount' ] to deeply equal []
Tests  1 failed | 4 passed | 46 skipped (51)
```

With the direct-call fix: 5/5 `mount reactivity` green. 2a was red before the fix (child inner unmount never called).

### Test results

| Package                        | Result                          |
| ------------------------------ | ------------------------------- |
| runtime/component              | 66/66 (was 62/64; +2 new tests) |
| runtime/runtime                | 321/324 (3 skipped)             |
| runtime/secure                 | 106/106                         |
| runtime/jay-4-react            | 16/16                           |
| jay-stack/stack-client-runtime | 35/35                           |

`yarn build:check-types` passes; prettier clean on changed files. `yarn confirm` not run (full rebuild); root `yarn test` passes (exit 0, 45 package suites, no failures).

### Code review round 1 follow-ups

- **Deviation — `mount()` is exception-safe**: if `enable()`, the `setMounted(true)` flush, or `element.mount()` throws, `isMounted` is reset to `false` and the error is rethrown, so a later `mount()` retries instead of being a no-op on an unmounted element. New test "should retry mounting the element after a failed mount" was red before the change (`expected ['unmount'] to equal ['unmount', 'mount']`), green after.
- Test 2b now has a comment pointing to Q7. `renderParentHosting` no longer needs its `as any` cast.
- Results: runtime/component 67/67. `yarn confirm`: build, type check and 60 package test suites passed; it stopped on one dev-server `hydration.test.ts` hook timeout (30s, SSR first request) — unrelated, and the file passes on its own (743/743). `yarn confirm` changed no files beyond those already modified.

### Code review round 2 follow-ups

- **Renumbered** from 254 to 256 (254/255 are taken by other open branches), then to 263 (256–262 are taken on main).
- **Deviation — failed `mount()` rolls back fully**: the catch now runs `batchReactions(() => setMounted(false))`, `reactive.disable()` and resets `isMounted = false` before rethrowing, so a failed mount leaves the component in the same state as before the call (effects cleaned up, reactive disabled). Before this, a following `unmount()` was a no-op and left effects running. New test "should leave the component unmounted, with effects cleaned up, after a failed mount" was red before the change (`expected ['run'] to equal ['run', 'cleanup']`), green after.
- **Decision — failure handling is asymmetric on purpose**: a failed `mount()` is retryable (rolled back to unmounted); a failed `unmount()` is not (`isMounted` is already `false`, so a second `unmount()` is a no-op and the element may stay partially mounted). `unmount()` still always runs `disable()` (`finally`), so no reactions keep running. Unmount failures are rare teardown errors; retrying a half-done teardown is not worth extra state.
- The `mkMounts` comment now says a signal read would subscribe whatever reaction is running when `mount()`/`unmount()` is called. `renderParentHosting`'s `parentCalls` defaults to `[]`.
- **Test counts**: `mount reactivity` 7 tests (3 repro, retry, rollback, 2a, 2b); runtime/component 68/68.
