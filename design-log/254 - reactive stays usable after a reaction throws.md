# Design Log #254 — Reactive Stays Usable After a Reaction Throws

## Status

**[Implemented]** — 2026-12-07. Development-ready after two independent review rounds; approved; implemented (see Implementation Results). Found while designing a separate reactive-flush change (warning on dropped backward writes).

## Decisions for the Implementer (TL;DR)

1. **Goal:** after a reaction throws inside `flush()`, a `Reactive` keeps batching, auto-batching and resolving `toBeClean()` as it did before the throw. The exception still propagates to the caller, unchanged.
2. **Change is internal to `packages/runtime/reactive/lib/reactive.ts`, two methods only:** `batchReactions` and `flush`. No new public API, no new type, no new option (see Null Hypothesis).
3. **`batchReactions`:** wrap the `this.flush()` call in its own `try/finally` so `inBatchReactions = false` and `dirtyResolve()` always run.
4. **`flush`:** move "clear the auto-batch schedule" (`isAutoBatchScheduled`, `clearTimeout`, `timeout`) and `dirtyResolve` from the end of the `try` into the `finally`, **before** the paired `reactivesToFlush` loop. `batchedReactionsToRun = []` stays in the `try` (not cleared on throw — current behaviour, TL;DR 6).
5. **`dirty` is resolved, never rejected**, after a throw. Resolving twice is a no-op (Promise semantics), so `flush`'s `finally` and `batchReactions`' `finally` may both call `dirtyResolve`.
6. **Not changed:** single forward-pass flush semantics; surviving pending marks after a throw (they run on the next flush, no new timer is scheduled for them); `disabled` behaviour; error masking when a `finally` throws; `ReactiveWithTracing`.
7. **Tests:** the two red tests in `packages/runtime/reactive/test/reactive.test.ts`, `describe('reactive stays usable after a reaction throws (DL #254)')`, must turn green with no edit to their expectations.
8. **Feedback loop:** neither agent-kit guide nor validation (see Feedback Loop Decision).

## Background

`Reactive` (`@jay-framework/reactive`) is the reactivity core under every jay component: signals mark reactions dirty, and dirty reactions run in a `flush()` that happens either at the end of an explicit `batchReactions(fn)` or in an auto-batch scheduled with `setTimeout(0)` on the first unbatched signal write. `toBeClean()` returns a promise (`dirty`) that resolves when no flush is pending. Component, runtime and secure packages all build on it, so a defect here reaches every component.

## Problem

All citations are `packages/runtime/reactive/lib/reactive.ts`, re-verified 2026-12-06 against `main` `c81158ac6`: every line number below matches; `lib/` has no diff from `main`.

1. **`inBatchReactions` stuck after a throw in a batch.** `batchReactions` (`:136-147`) calls `flush()` in its `finally` (`:143`) and only then resets `inBatchReactions = false` (`:144`) and resolves `dirty` (`:145`). If a reaction throws inside that `flush()`, `:144-145` are skipped. Every later `batchReactions` hits `:137` (`if (this.inBatchReactions …) return func()`) and runs without flushing; `triggerReaction` (`:116-117`) no longer schedules the auto-batch because `inBatchReactions` is true. The instance never flushes again on its own.
   Test: `should flush later batches after a reaction throws inside a batch`.
2. **`isAutoBatchScheduled` stuck and `dirty` never resolved after a throw in a flush.** `flush()` resets `isAutoBatchScheduled` (`:184-188`) and resolves `dirty` (`:190`) only on normal completion of the `try`. A throw in the auto-batch flush (`:153-156`) leaves `isAutoBatchScheduled = true`, so `ScheduleAutoBatchRuns` (`:149-158`) never schedules again, and `toBeClean()` (`:160-162`) returns a promise that never resolves.
   Test: `should keep auto-batching and resolve dirty after a reaction throws in the auto-batch flush`.

Impact: a single throwing user reaction (an effect or a render error) silently freezes all later updates of that component, and anything awaiting `toBeClean()` hangs.

## Prior Art / Adjacent Mechanisms

- **`runReaction` (`:169-174`)** already does the right thing for its own state: `pushRunningReaction` then `try { reaction } finally { popRunningReaction() }`. The global `runningReactions` stack survives a throw. This log applies the same "state paired with a scope is restored in `finally`" rule to the batch and flush flags.
- **`flush`'s existing `finally` (`:191-197`)** already resets `inFlush` and flushes paired `reactivesToFlush` on a throw. That is why `inFlush` is not stuck today; only the resets placed inside the `try` are.
- **`ReactiveWithTracing` (`reactive-with-tracing.ts:174-197`)** wraps reactions and `batchReactions` in `try/finally` for tracer bookkeeping. Its `flush` override (`:199-203`) calls `flushEnd` without `finally`; that is tracing-only and out of scope (noted in pre-mortem).
- **`ContextStack.doWithContext` (`packages/runtime/runtime/lib/context-stack.ts:4-11`)** — the same push / `try` / `finally` pop pattern in the runtime package.
- No existing recovery or error-boundary mechanism exists in `Reactive`; none is introduced.

## Null Hypothesis — why no new API

The defect is purely that cleanup sits on the success path. Moving it into `finally` is a local, behaviour-preserving fix for the non-throwing path (same statements, same order relative to reactions). Alternatives considered and rejected:

- **`onError` hook / error boundary option** — a new public surface for a problem that has no policy choice: the exception already propagates; callers who need handling already wrap their call or reaction. Rejected.
- **A `reset()` method callers invoke after catching** — pushes knowledge of internals to every consumer and still freezes consumers that don't know about it. Rejected.
- **Catch and swallow inside `flush`** — hides user errors. Rejected.

## Q&A

### Answered (2026-12-06)

1. **Resolve or reject `dirty` after a throw? → Resolve.** The exception already propagates to the caller (`batchReactions` caller, or the timer callback for the auto-batch). `toBeClean()` means "no flush pending", not "last flush succeeded". Rejecting would (a) report the same error twice and (b) raise an unhandled rejection for every `dirty` promise nobody awaits — `dirty` is created on every batch / schedule (`:139`, `:152`) whether or not `toBeClean()` is called.
2. **Should pending marks left by a throw schedule a new auto-batch? → No.** A reaction that throws deterministically would then re-throw on every timer tick (an endless async error loop). Surviving marks run on the next flush triggered by any later change (test 1 expects T retried in act 2; test 2 expects no timer pending after the throw). Because `batchedReactionsToRun = []` (`:189`) is skipped on a throw, marks of reactions that ran successfully _before_ the thrower also survive and re-run on the next flush. Per-index mark clearing would interact with the separate dropped-backward-writes effort, so it is out of scope. _Proposed test-plan addition (not yet written):_ an assertion pinning this accepted behaviour — a reaction that ran successfully before the thrower in the failing flush re-runs on the next flush.
3. **Interaction with paired reactives' `reactivesToFlush` (`:193-196`)? → No change.** It already runs in `flush`'s `finally`, so paired reactives are still flushed after a throw (`inFlush` is reset first, `:192`). If a paired reactive's own `flush()` throws inside that `forEach`, the remaining paired reactives are skipped and `clear()` (`:196`) is not reached; the stale entries flush on the next flush, and the throwing paired reactive recovers through its own fixed `finally`.

### Socratic questions

4. **Why not clear `batchedReactionsToRun` in `finally` too?** Clearing would drop the thrower's mark and the marks of reactions after it that never ran — their DOM would go stale with no retry. Keeping marks gives "retry on next change", which test 1 asserts (T retried in act 2).
5. **If `func()` in `batchReactions` throws, does a flush still happen?** Yes, as today: the outer `finally` runs `flush()`. Signals set before the throw are applied. Unchanged.
6. **If `func()` throws and then `flush()` also throws, which error surfaces?** The flush error (JS `finally` semantics replace the pending exception). This is current behaviour; the fix only guarantees the state resets still run. Aggregating errors is a policy change and out of scope.
7. **Why must the flush resets come before the paired loop in `finally`?** A paired reactive's `flush()` may throw; resets placed after the loop would be skipped again, re-creating Problem 2.
8. **Can resolving `dirty` in `flush`'s `finally` resolve a promise the batch still "owns"?** It already does today on success (`:190` runs inside a batch's nested flush, before `:145`). Resolution is idempotent and only observable asynchronously, by which point `batchReactions` has reset its flag. `batchReactions` then resolves the same promise synchronously right after (`:145`), so consumer-visible ordering is unchanged. No new ordering.
9. **What about a disabled reactive?** `flush` returns at `:178` before the `try`, so none of the new `finally` code runs — identical to today: the schedule flag and `dirty` stay pending until `enable()` flushes. `batchReactions` still resets its flag and resolves `dirty` in its own `finally` (as today on success).
10. **Can the auto-batch timer fire after a throwing batch flush?** If an auto-batch was scheduled before the batch, `flush`'s `finally` now clears the timeout, same as the success path does today. No stray timer.
11. **Re-entrancy: a reaction calls `batchReactions` during flush?** `:137` short-circuits on `inFlush`; unchanged. `inFlush` is reset in `finally` as today.

## Design

### `batchReactions`

```ts
batchReactions<T>(func: () => T) {
    if (this.inBatchReactions || this.inFlush) return func();
    this.inBatchReactions = true;
    [this.dirty, this.dirtyResolve] = mkResolvablePromise();
    try {
        return func();
    } finally {
        try {
            this.flush();
        } finally {
            this.inBatchReactions = false;
            this.dirtyResolve();
        }
    }
}
```

### `flush`

```ts
flush() {
    if (this.inFlush || this.disabled) return;
    this.inFlush = true;
    try {
        for (/* unchanged forward pass */) this.runReaction(index, ...);
        this.batchedReactionsToRun = [];          // success path only
    } finally {
        this.inFlush = false;
        this.clearAutoBatchSchedule();            // was :184-188
        this.dirtyResolve && this.dirtyResolve(); // was :190
        this.reactivesToFlush.forEach(/* unchanged */);
        this.reactivesToFlush.clear();
    }
}

private clearAutoBatchSchedule() {
    if (!this.isAutoBatchScheduled) return;
    this.isAutoBatchScheduled = false;
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = undefined;
}
```

Extracting `clearAutoBatchSchedule` is optional (readability); inlining the same four lines is equally acceptable.

### Load-bearing claims

- ✅ verified — the throw path skips `:144-145` and `:184-190`, and `:191-197` still runs (read `reactive.ts`).
- ✅ verified — calling a Promise resolve function a second time does nothing (ECMAScript Promise semantics), so `dirtyResolve` is safe to call twice.
- ✅ verified — no subclass in `packages/runtime` overrides `batchReactions`/`flush` other than `ReactiveWithTracing`, and it delegates to `super` (`reactive-with-tracing.ts:190-203`).
- ⚠️ assumed — no consumer in component/runtime depends on `toBeClean()` staying pending after an error; checked by Verification Criteria 4.

### Behaviour matrix

| Scenario                               | `inBatchReactions`      | auto-batch flag / timer    | `dirty`                                                 | pending marks                                         | exception                               |
| -------------------------------------- | ----------------------- | -------------------------- | ------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------- |
| No throw                               | reset                   | cleared                    | resolved                                                | cleared                                               | —                                       |
| Reaction throws in batch flush         | **reset** (was stuck)   | cleared                    | **resolved** (was pending)                              | kept                                                  | flush error to caller                   |
| Reaction throws in auto-batch flush    | n/a                     | **cleared** (was stuck)    | **resolved** (was pending)                              | kept, no new timer                                    | thrown from timer                       |
| `func()` throws, flush OK              | reset                   | cleared                    | resolved                                                | cleared                                               | `func` error                            |
| `func()` throws, flush throws          | reset                   | cleared                    | resolved                                                | kept                                                  | flush error (masks `func`'s, unchanged) |
| Paired reactive's flush throws in loop | own resets already done | cleared                    | resolved                                                | own marks kept; later paired skipped until next flush | paired error                            |
| Disabled                               | reset (batch path)      | untouched until `enable()` | batch path resolves; auto path pending until `enable()` | kept                                                  | —                                       |

## Implementation Plan

1. Edit `batchReactions` and `flush` in `packages/runtime/reactive/lib/reactive.ts` as in Design. No other file in `lib/`.
2. Run `yarn vitest run` (or `yarn test`) in `packages/runtime/reactive`: the two DL #254 tests turn green; all others stay green.
3. Run `yarn test` in `packages/runtime/component` and `packages/runtime/runtime`.
4. CHANGELOG: skip — `packages/runtime/reactive` has no CHANGELOG (verified 2026-12-06; the package holds only `lib/`, `test/`, `readme.md` and config). No version bump.
5. Append Implementation Results to this log; set status `[Implemented]` here and in `design-log/index.md`.

## Examples

```ts
const reactive = new Reactive();
const [count, setCount] = reactive.createSignal(0);
reactive.createReaction(() => {
  if (count() === 1) throw new Error('render failed');
});

try {
  reactive.batchReactions(() => setCount(1));
} catch {} // error reaches caller
reactive.batchReactions(() => setCount(2)); // before: no flush ever again
// after: flushes, reaction runs with 2
await reactive.toBeClean(); // before: may hang; after: resolves
```

## Trade-offs

- **+** Minimal diff, no API change, success path executes the same statements in the same order.
- **+** Matches the existing `runReaction` / `ContextStack` pattern.
- **−** Successful reactions before the thrower re-run on the next flush (kept marks). Accepted to avoid dropping the thrower's and later reactions' marks; revisit with the dropped-backward-writes effort.
- **−** A deterministic thrower throws on every later flush of that reactive. This is visible and honest, versus today's silent freeze.

## Scope Pre-mortem

"This shipped and caused a problem — why?"

- _A consumer relied on `toBeClean()` never resolving after an error_ — unlikely and a bug in itself; tests in component/runtime are the check.
- _Nested double `finally` makes `flush`'s error mask `func`'s error_ — already true today; documented (Q6), not worsened.
- _Paired-reactive loop throws before resets_ — prevented by ordering resets first (Q7).
- _Tracing reactive reports an unbalanced `flush` / `flushEnd` on throw_ — pre-existing tracing-only issue in `reactive-with-tracing.ts:199-203`; out of scope, could be a follow-up.
- _A batch starts while an auto-batch is scheduled_ — `:139` overwrites `dirty`/`dirtyResolve`, orphaning the auto-batch's promise (a `toBeClean()` awaiter from before the batch never resolves). Existing behaviour, not worsened by this design; out of scope.
- _Scope creep into mark clearing or error aggregation_ — explicitly excluded (TL;DR 6).

## Feedback Loop Decision (agent-kit / validation)

**Neither.** This is an internal runtime robustness fix with no new pattern for agents to follow and no authoring mistake that can be detected at build time: whether a user reaction throws is a runtime property. The regression is guarded by the two unit tests.

## Verification Criteria

- [x] `should flush later batches after a reaction throws inside a batch` is green.
- [x] `should keep auto-batching and resolve dirty after a reaction throws in the auto-batch flush` is green (no timeout).
- [x] Full `packages/runtime/reactive` suite green, no expectation changes outside the DL #254 describe.
- [x] `yarn test` in `packages/runtime/component` and `packages/runtime/runtime` green, unaffected.
- [x] Only `batchReactions` and `flush` (plus optional private helper) changed in `lib/reactive.ts`; no public API diff; no version bump.

## Implementation Results

2026-12-07. Implemented as designed, no deviations in behaviour.

- `lib/reactive.ts`: `batchReactions` wraps `flush()` in an inner `try/finally` that resets `inBatchReactions` and resolves `dirty`. In `flush`, the auto-batch schedule clear (extracted into a private `clearAutoBatchSchedule()`) and `dirtyResolve` moved from the end of the `try` into the `finally`, after `inFlush = false` and before the paired-reactive loop. `batchedReactionsToRun = []` stays in the `try`. No public API change, no version bump.
- Test added (approved addition to the plan): `should keep both reactives usable when a paired reactive throws during the paired flush`, a guard for the Q7 ordering. It passes on the pre-fix code too (there the resets ran in the `try` before the paired loop), so it is a regression guard against moving the resets after the loop, not a reproduction. The proposed Q2 assertion (an earlier successful reaction re-runs after a throw) was not added.
- Corrections to the review-phase text: the `ReactiveWithTracing` range in Prior Art reads `:174-197`; `createReaction` there starts at `:173`. In the behaviour matrix, the Disabled row's "pending marks: kept" is unchanged from today on both paths.
- Results: `packages/runtime/reactive` 44/44 (the 2 reproduction tests red → green, the guard green); `packages/runtime/component` 61/61; `packages/runtime/runtime` 321 passed, 3 skipped; `yarn confirm` passes.
- Follow-up left open: `ReactiveWithTracing.flush` calls `flushEnd` outside a `finally`, so a tracer sees an unmatched flush on a throw.
