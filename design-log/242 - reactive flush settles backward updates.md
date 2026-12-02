# Design Log #242 — Reactive Flush Settles Backward Updates

## Status

**[Design]** — 2026-12-01. Awaiting review and approval. No implementation yet.

## Status: awaiting expert decision

Added 2026-12-02. The reproduction tests are written and red; **no fix is implemented** and `lib/` is unchanged. The design below is the recommendation, not an approved plan. Decisions D1–D4 need a reactive expert's call before implementation starts.

### Symptoms observed

Minimal repro (the shape of tests 1–3):

```ts
const reactive = new Reactive();
const [a, setA] = reactive.createSignal(1);
const [b, setB] = reactive.createSignal(0);
reactive.createReaction(() => seen.push(b()));   // reaction 0
reactive.createReaction(() => setB(a() * 10));   // reaction 1 sets a signal reaction 0 reads
reactive.flush();                                // seen = [0, 10]
reactive.batchReactions(() => setA(2));          // b becomes 20, but seen stays [0, 10]
```

Actual run (2026-12-02, `packages/runtime/reactive`, `vitest run`): **9 failed | 42 passed (51)**. All 41 pre-existing tests pass. Every result matches the prediction in the Reproduction Test Plan.

| # | Test | Prediction | Actual red output |
|---|------|-----------|-------------------|
| 1 | backward update (batchReactions) | red | `expected [ +0, 10 ] to deeply equal [ +0, 10, 20 ]` |
| 2 | backward update (auto batch) | red | `expected 10 to be 30` |
| 3 | backward update (explicit flush) | red | `expected 10 to be 40` |
| 4 | single pass when no backward marks | green | green |
| 5 | converging backward chain | red | reaction 1: `expected "vi.fn()" to be called 1 times, but got 0 times` (reaction 2 ran once; reactions 1 and 0 never ran) |
| 6 | throw on endless re-trigger | red | `expected [Function] to throw an error` |
| 7 | usable after the guard throws | red | `expected [Function] to throw an error` (act 1) |
| 8 | later batches flush after a throw in a batch | red | R: `expected "vi.fn()" to be called 1 times, but got 0 times` (act 2 returned early, `inBatchReactions` stuck) |
| 9 | retry only the thrower | red | r0: `expected "vi.fn()" to be called 1 times, but got 2 times` |
| 10 | auto-batch and dirty after a throw in the auto-batch flush | red (timeout) | `Error: Test timed out in 1000ms.` (`toBeClean()` never resolves) |

### Open decisions for the reactive expert

**D1 — What does a flush that never settles do?** (tests 6, 7)

| Option | Pros | Cons |
|--------|------|------|
| A. Loop until stable; throw after 100 passes (**current recommendation**) | Cycles fail loudly with the indices involved; no silent inconsistent state | A reaction that increments its own signal (`setN(n() + 1)`), today silently run once, now throws. Phase 4 grep must find such code first |
| B. Loop until stable; after 100 passes stop silently (or `console.warn`) and drop marks | No new exceptions for existing code | Cycles still leave state inconsistent, just less often |
| C. Run exactly one extra pass for backward marks, no loop | Smallest change; self-incrementing reactions run twice, not forever | Does not fix chains deeper than one backward step (test 5 needs two extra passes) |
| D. Loop until stable with no guard | Simplest | A real cycle hangs the tab |

Implication for self-incrementing reactions: under A they become an error (needs an audit and a readme note); under B/C they run a bounded number of extra times; under D they hang.

**D2 — Which reactions re-run on the next flush after a reaction throws?** (test 9; test 8's `T = 2` holds under both)

| Option | Pros | Cons |
|--------|------|------|
| A. Only the thrower and reactions not yet reached (**current recommendation**) | No redundant re-runs of reactions that succeeded; follows from clearing marks before running | Behaviour change; a reaction relying on being re-run after a sibling's failure would not be |
| B. Today's re-run-all (keep every mark when a throw escapes) | No behaviour change | Already-successful reactions run twice; harder to combine with clear-before-run (needs a snapshot of marks) |

**D3 — Fix the pre-existing stuck-after-throw bugs in this change or separately?** (tests 7, 8, 10)

Three defects exist today independent of backward marks: a throw inside `batchReactions` leaves `inBatchReactions = true` (later batches never flush); a throw in the auto-batch flush leaves `isAutoBatchScheduled = true` (later sets never auto-flush); and `dirty` is never resolved (`toBeClean()` hangs).

| Option | Pros | Cons |
|--------|------|------|
| A. Fix here (**current recommendation**) | D1-A introduces a new throw path that hits exactly these bugs; one coherent `finally` story | Larger change to review |
| B. Separate design log | Smaller, focused diffs | If D1-A is chosen, the guard throw leaves the reactive stuck until the second change lands; tests 7, 8, 10 move to that log |

**D4 — Other judgment calls the log leaves open**

- **Test 10 is red by timeout**, not by an assertion. Options: keep it (honest, 1000 ms cost; **current choice**), or split it so the dirty check uses a race against a resolved sentinel and fails fast. The test also relies on Vitest's fake `runAllTimers` rethrowing a timer error (⚠️ assumed; not exercised yet because the test times out first).
- **Pass limit value** (100) and whether it is a module constant or configurable.
- **Guard throw in the auto-batch path** is untested by design (see Reproduction Test Plan); confirm that is acceptable.
- **Paired-reactive flush** (`reactivesToFlush`) stays untouched; confirm cross-reactive backward updates are out of scope.

Demo of the bug (not committed): a page using the built package shows the rendered value stuck at 3 while the expected value is 10, 5, 0.

## Decisions for the Implementer (TL;DR)

1. **Bug:** inside one `Reactive.flush`, a reaction at index `j` that sets a signal read by an already-run reaction at index `i < j` re-marks `batchedReactionsToRun[i]`, and the post-loop reset `this.batchedReactionsToRun = []` (`packages/runtime/reactive/lib/reactive.ts:189`) erases that mark. Reaction `i` never sees the new value. No timeout is left to pick it up either (`:184-188` cancels it).
2. **Fix = loop until stable, inside `flush()` only.** Keep today's single forward scan over the in-place `batchedReactionsToRun` array (so forward marks are still consumed in the same pass, and DAGs in index order still run each reaction once). Add an outer loop that runs another forward pass only when a **backward mark** happened during the pass.
3. **Backward mark detection is O(1), not a scan.** Track the scan position in a new private field `flushCursor`. In `triggerReaction` (`:116-122`), when `this.inFlush && index <= this.flushCursor`, set private `needsAnotherPass = true`. `index == flushCursor` counts (a reaction re-marking itself).
4. **Clear each entry before running it** (`batchedReactionsToRun[index] = 0` then `runReaction`). A mark that arrives while or after the reaction runs survives for the next pass. The `= []` reset at `:189` stays, but only runs once the loop settles.
5. **Infinite-loop guard:** `MAX_FLUSH_PASSES = 100` (module constant in `reactive.ts`). On exceeding it, `abortUnsettledFlush` clears `batchedReactionsToRun` and **throws**; the auto-batch schedule is cleared and the **current** `dirtyResolve` (the newest promise, see Q&A on `ScheduleAutoBatchRuns`) is resolved by `flush`'s `finally` (items 9, 10), not by `abortUnsettledFlush`. The error is `Error('Reactive flush did not settle after 100 passes: reactions [<indices>] keep re-triggering each other. A reaction is probably setting a signal that an earlier reaction reads, in a cycle. Break the cycle or compare values before setting.')`. The reactive stays usable afterwards only together with item 6.
6. **`batchReactions` must survive a throwing `flush`.** Today (`:142-146`) `flush()` runs in `finally` and `inBatchReactions = false; dirtyResolve()` run *after* it, so any throw out of `flush` leaves `inBatchReactions = true` forever: later batches return early without flushing (`:137`), `triggerReaction` never schedules an auto-batch (`:117`), and `dirty` never resolves. Fix: nested `try { this.flush() } finally { this.inBatchReactions = false; this.dirtyResolve(); }` inside the outer `finally`. This also fixes the same pre-existing defect for an ordinary reaction throwing inside a batch (in scope: same two lines, and test 7 cannot pass without it).
7. **A throwing reaction keeps its mark.** `runForwardPass` restores the thrower's mark (`Math.max`) before re-throwing, so it is retried on the next flush as today. Reactions that already ran in that flush are *not* retried (today they are, because nothing is cleared). Behaviour change, see Design.
8. **Scope:** `flush`, `triggerReaction` and `batchReactions` of one `Reactive` instance, plus a `try/finally` in `ReactiveWithTracking.flush` (`reactive-with-tracing.ts:199-203`) so `flushEnd` runs when `super.flush()` throws. Paired-reactive flush (`:193-196`) is untouched. No public API change. No version bumps. The repo has **no CHANGELOG** (verified 2026-12-01): do not create one; behaviour changes are recorded in this log (Behaviour Changes section) and in the reactive readme.
9. **Auto-batch clear moves into `flush`'s `finally`.** Today a reaction throwing during the timeout flush skips `:184-188`, leaving `isAutoBatchScheduled = true` with no timeout pending, so `ScheduleAutoBatchRuns` (`:150`) never schedules again and later sets outside a batch never auto-flush. Clearing the schedule in `flush`'s `finally` (same reasoning as item 6) fixes it; test 10 covers it.
10. **`dirty` is resolved in `flush`'s `finally`.** Today `:190` is skipped when a reaction throws during a timeout or explicit flush, so `toBeClean()` hangs forever. `flush`'s `finally` calls `this.dirtyResolve` read at that moment (the newest promise) on every exit, normal, reaction throw or guard throw. Pending marks left by a throw do not keep `dirty` unresolved; they run on the next flush (same policy as item 6 for batches). Test 10 covers it.
11. **Tests first:** add the red reproduction tests in `packages/runtime/reactive/test/reactive.test.ts` (new `describe('backward updates within a flush')`) before touching `reactive.ts`.

## Background

`@jay-framework/reactive` is the signal/reaction core used by the Jay runtime (7 packages under `packages/` declare a dependency on it, ✅ verified by grep of `package.json` files 2026-12-01: runtime, component, secure, jay-4-react, ui-kit, markdown, data-files). A `Reactive` owns an indexed list of reactions. Signal setters mark dependent reactions in `batchedReactionsToRun`; `flush()` runs marked reactions in ascending index order. Flushes happen at the end of `batchReactions` (`reactive.ts:136-147`), on a `setTimeout(0)` auto-batch (`:149-158`), on explicit `flush()`, and on `enable()` (`:200-203`).

The package readme promises that reactions run "at the end of a batch" or on the auto-batch timeout, and that `toBeClean()` resolves once reactions have run. It does not promise that a value set during a flush may be lost.

All `reactive.ts` line citations in this log are ✅ verified against the file on branch `reactive_flush_ordering` (2026-12-01). External-library behaviour is ⚠️ assumed from their public docs.

Related logs: #06 state management, #31 rename createState to createSignal, #32 Reactive Pairing fixes.

## Problem

Index order is creation order, which is usually dependency order (a derived signal is created after its sources). It is not always so: a reaction created early can read a signal that a reaction created later writes (for example a component reaction that reads a signal which a later-created effect normalizes or derives). In that case the update is silently dropped:

Trace (batch path), with reaction 0 = `() => seen.push(b())`, reaction 1 = `() => setB(a() * 10)`:

1. `batchReactions(() => setA(2))` sets `inBatchReactions = true` (`:138`) and runs `func`.
2. `setA` → `setter` (`:70-79`) → `triggerReactions` (`:56-68`) → `triggerReaction(1, FULL, false)` (`:116-122`) → `batchedReactionsToRun[1] = FULL`.
3. `finally` → `flush()` (`:143`, `:177`). `inFlush = true` (`:179`). Loop (`:181-183`): index 0 is unmarked, index 1 runs.
4. Reaction 1 calls `setB(20)` → `triggerReaction(0, …)` → `batchedReactionsToRun[0] = FULL`. The loop cursor is already past 0.
5. Loop ends. `:189` `batchedReactionsToRun = []` erases the mark on 0.
6. Result: `b() === 20`, reaction 0 last saw `10`. Nothing is scheduled to fix it.

Auto-batch path: same, except `triggerReaction` calls `ScheduleAutoBatchRuns` (`:117`), which is a no-op because `isAutoBatchScheduled` is still `true` during the timeout flush (`:150`), and `:184-188` then clears the flag and timeout. Explicit `flush()`: same loss.

Consumers work around it today by deferring the set (e.g. a microtask or timeout) so it lands in a later flush. That costs an extra render, is easy to forget, and the failure is silent.

## Prior Art / Adjacent Mechanisms

| Mechanism | Where | Relevance |
| --- | --- | --- |
| Forward scan of in-place `batchedReactionsToRun` | `reactive.ts:181-183` | Already handles forward marks (`j > cursor`) in the same pass; this is why `should run reactions in dependency order` (`test/reactive.test.ts:375-401`) passes. Must be preserved. Does not handle backward marks. |
| `batchReactions` nesting | `reactive.ts:137` | Returns `func()` without flushing when already `inFlush`. Sets inside a reaction are thus folded into the current flush, which is correct only if the flush picks them up. Constrains: fix must be inside `flush`. |
| Auto-batch timeout | `reactive.ts:149-158` | Could re-run dropped work in a later macrotask, but `:184-188` cancels it, and even if kept it would produce an extra async render with intermediate inconsistent state. Does not solve. |
| Paired reactives (`reactivesToFlush`) | `reactive.ts:62-66`, `:193-196`, DL #32 | Already a "flush again after" mechanism, but across instances, after `inFlush` is cleared. Not applicable within one instance; left untouched. |
| `ReactiveWithTracking` | `reactive-with-tracing.ts:144-203` | Overrides `triggerReaction` and `flush` by delegating to `super`. Inherits the fix; only `flush` gains a try/finally so `flushEnd` runs on throw (TL;DR 8). |
| Preact Signals | external | Batches effects and loops until no pending effects; throws `Cycle detected` when batch iteration exceeds a limit (about 100). |
| Vue scheduler | external | Re-queues jobs flushed during a flush; warns `Maximum recursive updates exceeded` at 100 per job. |
| SolidJS | external | Runs updates until queues drain; throws `Potential Infinite Loop` on runaway re-entry. |

Common pattern across libraries: drain until stable, bounded by an iteration guard of about 100, and fail loudly on a cycle.

## Null Hypothesis

- **"Consumers should defer."** That is the current workaround: silent failure, extra render, and knowledge every author must carry. Rejected.
- **"Create reactions in dependency order."** Not always possible (reactions are created by the runtime and component code in lifecycle order, and dependencies can change per run since they are re-tracked each run, `:164-175`). Not enforceable statically.
- **"Keep the auto-batch timeout alive instead of cancelling it."** Defers the fix to a later macrotask, leaves `toBeClean()` resolved while state is inconsistent, and does nothing for `batchReactions`, which runs synchronously. Rejected.
- **"Topologically sort reactions."** Requires a dependency graph the package deliberately avoids (`:50-53` comments on the speed of the boolean-array tracking). Far larger change. Rejected.

No existing primitive settles backward marks, so `flush` itself must loop. No new public API is added.

## Questions and Answers

**Q: Throw or log on the guard?**
A: Throw, after restoring a clean state (pending cleared by `abortUnsettledFlush`; schedule cleared, `dirty` resolved and `inFlush` reset by `flush`'s `finally`). Matches Preact/Solid and the repo rule "prefer exceptions". A cycle is a bug in the consumer and must be visible. Logging would hide it the same way today's drop does.

**Q: Will reactions now run more than once per flush?**
A: Only reactions that were genuinely re-invalidated after they ran. Today those reactions show stale values; after the fix they run once per extra pass. For DAGs where writers have lower indices than readers, behaviour is identical to today (single pass).

**Q: Why not swap the array per pass (`toRun = pending; pending = []`)?**
A: It breaks forward consumption in the same pass: a reader marked both initially and by an earlier writer would run with a stale value in pass 1 and again in pass 2 (a glitch). The existing dependency-order test (`test/reactive.test.ts:375-401`, `reaction2.mock.calls[1][0] === 26`) would fail. Keep the in-place scan.

**Q: A reaction that reads and sets the same signal (`setCount(count() + 1)`)?**
A: Today it runs, re-marks itself, and the mark is wiped, so it stops. After the fix it is a self-cycle and hits the guard (throws). A converging self-write (`setX(clamp(x()))`) settles after one extra pass because the setter ignores `===` values (`:73-76`). This is a deliberate behaviour change; recorded under Behaviour Changes and in the readme.

**Q: Is 100 the right cap?**
A: Yes, matches Preact and Vue; real backward chains settle in 2-3 passes. Not configurable (no second use case).

**Q: Should `triggerReaction` stop calling `ScheduleAutoBatchRuns` when `inFlush`?**
A: Not needed: during a timeout flush the flag is already set, and in other flushes `:184-188` clears any timeout scheduled mid-flush. Left unchanged to keep the diff minimal. Consequence the implementer must respect: on an **explicit `flush()` outside a batch**, a set inside a reaction calls `ScheduleAutoBatchRuns`, which replaces `dirty`/`dirtyResolve` with a fresh promise mid-flush (`:152`). `flush`'s `finally` (the single place that resolves it, TL;DR 10) must therefore call `this.dirtyResolve` read at that moment (the newest), never a reference captured at flush start, or `toBeClean()` hangs.

**Q: Cross-instance cycles via pairing (A flushes B flushes A ...)?**
A: Out of scope. Pairing flushes run after `inFlush` is cleared (`:193-196`) and are a separate mechanism (DL #32). Recorded in the pre-mortem.

## Design

### Changes to `packages/runtime/reactive/lib/reactive.ts`

New private fields on `Reactive`:

```ts
private flushCursor = -1;
private needsAnotherPass = false;
```

`triggerReaction` (`:116-122`): after recording the measure, add

```ts
if (this.inFlush && index <= this.flushCursor) this.needsAnotherPass = true;
```

`flush` (`:177-198`) becomes (shape, not final code):

```ts
flush() {
    if (this.inFlush || this.disabled) return;
    this.inFlush = true;
    try {
        this.runPassesUntilStable();
        this.batchedReactionsToRun = [];
    } finally {
        this.clearAutoBatchSchedule();        // existing :184-188, moved here (TL;DR 9)
        this.dirtyResolve && this.dirtyResolve(); // existing :190, moved here; newest promise (TL;DR 10)
        this.flushCursor = -1;
        this.inFlush = false;
        // existing reactivesToFlush handling, unchanged (:193-196)
    }
}

private runPassesUntilStable() {
    let passCount = 0;
    do {
        if (++passCount > MAX_FLUSH_PASSES) this.abortUnsettledFlush();  // throws
        this.needsAnotherPass = false;
        this.runForwardPass();
    } while (this.needsAnotherPass);
}

private runForwardPass() {
    for (let index = 0; index < this.batchedReactionsToRun.length; index++) {
        const measureOfChange = this.batchedReactionsToRun[index];
        if (!measureOfChange) continue;
        this.flushCursor = index;
        this.batchedReactionsToRun[index] = MeasureOfChange.NO_CHANGE;
        this.runReaction(index, measureOfChange);
    }
}
```

`abortUnsettledFlush()` collects the still-marked indices for the message, then clears `batchedReactionsToRun` and throws the error from TL;DR item 5 (the schedule and `dirty` are handled by `flush`'s `finally`).

`disable()` called by a reaction mid-flush: the pass loop does not check `disabled`, so it keeps running passes until stable, exactly as today's single loop keeps running to the end. Unchanged, not tested.

### Changes to `packages/runtime/reactive/lib/reactive-with-tracing.ts` (`:199-203`)

```ts
flush() {
    this.reactiveTracer.flush(this.name);
    try { super.flush(); }
    finally { this.reactiveTracer.flushEnd(this.name); }
}
```

Without it a guard or reaction throw leaves the tracer's flush span open. No test (tracer output only); covered by `yarn test` staying green.

### Ordering guarantees (documented in the readme `flush` section)

1. Within a pass, marked reactions run in ascending index order (unchanged).
2. A reaction marked at a higher index than the one currently running runs in the same pass (unchanged).
3. A reaction marked at an index at or below the running one runs in the next pass, still in index order, before `flush` returns and before `toBeClean()` resolves (new).
4. Each pass runs a reaction at most once; the reaction receives the max `MeasureOfChange` accumulated since it last ran (unchanged semantics of `:118-121`).
5. If reactions keep re-marking each other for more than 100 passes, `flush` throws and the reactive is left with no pending reactions (new).

### Exception from a reaction (not the guard)

Today: the exception propagates, `:189` is skipped, so **every** entry stays marked — the thrower, the ones not yet reached, and the ones that already ran — and all of them re-run on the next flush.

After: entries are cleared before running, so already-run reactions are **not** retried (they ran successfully; re-running them was redundant). To keep the thrower retried, `runForwardPass` wraps the call:

```ts
try { this.runReaction(index, measureOfChange); }
catch (error) {
    this.batchedReactionsToRun[index] = Math.max(measureOfChange, this.batchedReactionsToRun[index] || 0);
    throw error;
}
```

Entries not yet reached stay marked. `flush`'s `finally` clears the auto-batch schedule, resolves `dirty`, resets `inFlush` and `flushCursor`; `batchReactions`' nested `finally` (TL;DR 6) resets `inBatchReactions` and resolves `dirty`. Recorded under Behaviour Changes below.

### Changes to `batchReactions` (`:136-147`)

```ts
try { return func(); }
finally {
    try { this.flush(); }
    finally { this.inBatchReactions = false; this.dirtyResolve(); }
}
```

### Behaviour Changes (recorded here and in the reactive readme; no CHANGELOG exists)

- Backward updates within a flush are now applied before `flush` returns (fix).
- Self-cycling or mutually cycling reactions now throw after 100 passes instead of silently stopping.
- After a reaction throws, only the thrower (and reactions not yet reached) re-run on the next flush; already-run reactions are not retried.
- `batchReactions` and the auto-batch schedule no longer stay stuck after a throw (fix).

### Diagram

```mermaid
flowchart TD
    A[flush] --> B[pass++ > 100?]
    B -- yes --> X[clear pending, throw]
    B -- no --> C[needsAnotherPass = false; forward pass]
    C --> D{needsAnotherPass?}
    D -- yes --> B
    D -- no --> E[reset array]
    E --> F[finally: clear schedule, resolve newest dirty, reset inFlush]
    X --> F
```

### Examples

✅ After the fix, no deferral is needed:

```ts
reactive.createReaction(() => render(selected()));        // index 0
reactive.createReaction(() => setSelected(clamp(raw()))); // index 1
reactive.batchReactions(() => setRaw(99)); // render sees the clamped value in the same flush
```

❌ A real cycle now throws instead of silently stopping:

```ts
reactive.createReaction(() => setB(a() + 1));
reactive.createReaction(() => setA(b() + 1));
```

## Reproduction Test Plan (red first)

File: `packages/runtime/reactive/test/reactive.test.ts`, new `describe('backward updates within a flush')`. Each test carries the bug doc comment (expected vs actual, "Found in: Design Log #242"). Shared setup: signals `a = 1`, `b = 0`; reaction 0 pushes `b()` to `seen`; reaction 1 does `setB(a() * 10)`; then `reactive.flush()` to settle creation (`seen` is `[0, 10]`; see note).

Note: the creation-time settle relies on reaction 1's initial run happening outside a flush (`createReaction` → `runReaction`, `:128-134`), so the mark on 0 schedules an auto-batch that `flush()` consumes. The setup asserts `seen` equals `[0, 10]` so the precondition is explicit.

1. `should re-run an earlier reaction when a later reaction sets its signal (batchReactions)` — `batchReactions(() => setA(2))`; expect `seen` to equal `[0, 10, 20]`. Today: `[0, 10]`. Red.
2. `... (auto batch)` — `setA(3); await reactive.toBeClean()`; expect last `seen` entry `30`. Red.
3. `... (explicit flush)` — `setA(4); reactive.flush()`; expect last `seen` entry `40`. Red.
4. `should run a single pass when there are no backward marks` — the existing dependency-order scenario (`test/reactive.test.ts:375-401`) shape: writer at lower index, reader at higher, reader also marked initially; after one `batchReactions` set, expect each reaction's call count to increase by exactly 1 and the reader to see the final value. Green today and must stay green (guards against extra passes).
5. `should settle a converging backward chain` — signals `x = 1`, `y = 0`, `z = 0`. Reaction 0: `seen0.push(z())`. Reaction 1: `setZ(y() + 1)`. Reaction 2: `setY(x() * 10)`. After creation settle (`flush()`), reset call counters. Act: `batchReactions(() => setX(2))`. Pass 1 runs 2 (`y = 20`, backward mark on 1). Pass 2 runs 1 (`z = 21`, backward mark on 0). Pass 3 runs 0. Expect: reaction 2 ran exactly 1 time, reaction 1 exactly 1, reaction 0 exactly 1, last `seen0` entry `21`. Today: reactions 1 and 0 ran 0 times, last `seen0` entry stale. Red.
6. `should throw when reactions re-trigger each other forever` — cycle from the ❌ example gated by a `started` signal; `expect(() => reactive.batchReactions(() => setStarted(true))).toThrow(/did not settle after 100 passes/)`. Red today (no throw).
7. `should stay usable after the infinite-loop guard throws` — self-contained (no dependence on test 6): builds its own fresh `Reactive`, the gated cycle from test 6, and a separate reaction R reading an unrelated signal `u`. Baseline after creation and `flush()`: R called 1 time. Act 1: `expect(() => reactive.batchReactions(() => setStarted(true))).toThrow(/did not settle/)`. Act 2: `reactive.batchReactions(() => { setStarted(false); setU(1); })` must not throw. Expect R called exactly 2 times, R's last call received `1` (the value set in act 2, e.g. its pushed/argument value equals `1`, not the baseline `0`), and `await reactive.toBeClean()` resolves. Red today (act 1 does not throw).
8. `should flush later batches after a reaction throws inside a batch` — signals `g = 0`, `u = 0`; module-level plain counter `let throwsLeft = 0` (**not** a signal). Reaction T: reads `g`, then `if (throwsLeft > 0) { throwsLeft--; throw new Error('boom') }`. Reaction R: reads `u`. Create, `flush()`, reset mock counters (baseline T=0, R=0), then `throwsLeft = 1`. Act 1: `expect(() => reactive.batchReactions(() => setG(1))).toThrow('boom')`; expect T=1, R=0, `throwsLeft === 0`. Act 2: `reactive.batchReactions(() => setU(1))` must not throw; expect R=1 and R received `1`; T=2 (its restored mark is retried and no longer throws, since `throwsLeft` is 0); `await reactive.toBeClean()` resolves. Red today (`inBatchReactions` stuck `true`, so act 2 returns early: R=0).
9. `should retry only the throwing reaction on the next flush` — signal `s`; module-level plain closure variable `let shouldThrow = true` (**not** a signal, so flipping it re-marks nothing and the retry can only come from the restored mark). Reaction 0: reads `s`. Reaction 1: reads `s`, then `if (shouldThrow) throw`. Reaction 2: reads `s`. Create with `shouldThrow = false`, `flush()`, then set `shouldThrow = true` and reset mock counters (baseline: r0=0, r1=0, r2=0). Act 1: `expect(() => reactive.batchReactions(() => setS(1))).toThrow()`; expect r0=1, r1=1, r2=0. Act 2: `shouldThrow = false; reactive.flush()`; expect r0=1, r1=2, r2=1. Red today (r0=2 because nothing is cleared).
10. `should keep auto-batching and resolve dirty after a reaction throws in the auto-batch flush` — uses `vi.useFakeTimers()`; the `describe` has `afterEach(() => vi.useRealTimers())`. Give the test a short timeout (e.g. 1000 ms) because one assertion hangs today. Reaction T reads `g` and throws while plain variable `shouldThrow` is true; reaction R reads `u`. Create, `flush()`, reset mock counters, set `shouldThrow = true`.
    - Act 1: `setG(1)` outside a batch; `expect(vi.getTimerCount()).toBe(1)`; `expect(() => vi.runAllTimers()).toThrow()` (⚠️ assumed: Vitest's fake `runAllTimers` rethrows an error thrown by a timer callback). Then `await reactive.toBeClean()` must resolve (TL;DR 10; awaiting an already-resolved promise needs no timer).
    - Act 2 (no await before the timer runs): `shouldThrow = false; setU(1)`; `expect(vi.getTimerCount()).toBe(1)`; `vi.runAllTimers()` (must not throw); expect R called exactly 1 time with `1`, and `vi.getTimerCount()` is `0`.
    - Red today: the `toBeClean()` in act 1 never resolves (`:190` skipped), so the test times out; with that line removed, act 2's `getTimerCount()` assertion fails with `0` (`isAutoBatchScheduled` stuck `true`, so no timeout is scheduled).

Not tested: the guard throw inside the `setTimeout` auto-batch path. It goes through the same `runPassesUntilStable`/`abortUnsettledFlush` code as test 6 and the same `finally` as test 10, so the combination adds no new branch; asserting an exception thrown from a timer callback needs fake-timer plumbing for no extra coverage.

Existing tests (all 40+ in this file, notably `reaction ordering` and `reactive pairing`) must stay green unchanged.

## Implementation Plan

Phase 1: Add tests 1-10 above; run `yarn vitest run` in `packages/runtime/reactive`; confirm 1-3 and 5-10 red, test 4 and the rest green.
Phase 2: Implement the `reactive.ts` changes from Design. Confirm all green.
Phase 2b: `ReactiveWithTracking.flush` try/finally (Design).
Phase 3: Readme `flush` section: add the five ordering guarantees, the cycle error message, and the Behaviour Changes list. No CHANGELOG (none exists; do not create one). Search `packages/jay-stack/stack-cli/agent-kit-template/` (and any other agent-kit / role-guide markdown under `packages/`) for advice to defer signal sets (`queueMicrotask`, `setTimeout`, `Promise.resolve().then` near a signal setter, or "defer"/"next tick" wording); remove any hit. A pre-check on 2026-12-01 found none (only CLI wait loops in `cli-commands.md`).
Phase 4: grep jay's own packages (sources **and** each package's own `test/` files, including `packages/runtime/reactive/test/`) for reactions that may now cycle and list each hit with a verdict (converges / will now throw) in Implementation Results. Cover: (a) a reaction that reads and sets the same signal, e.g. `setX(x() + …)` inside `createReaction`; (b) **divergent object-valued cycles**: a reaction that sets a signal to a fresh object/array each run (`setX({...})`, `setX([...x()])`, `.map`/`.filter` results) where that signal feeds back (directly or through other reactions) into the writer, since `===` never matches; (c) **computed / memo signals that read their own output** (`createMemo`/derived signals whose computation reads the signal it produces). then `yarn build` and `yarn test` at repo root (all reactive consumers), then `yarn confirm`.
Phase 5: Append Implementation Results here; flip status and index to `[Implemented]`.

## Verification Criteria

- [ ] Backward update applied in all three flush paths — tests 1, 2, 3.
- [ ] A flush with no backward marks performs exactly one pass — test 4.
- [ ] Backward chains settle with exact run counts — test 5.
- [ ] Cycle throws with the documented message — test 6.
- [ ] Reactive usable after guard throw and after a reaction throw in a batch — tests 7, 8.
- [ ] Only the throwing reaction is retried — test 9 (exact counts r0=1, r1=2, r2=1 after act 2).
- [ ] Auto-batch keeps working and `dirty` resolves after a throw in the timeout flush — test 10.
- [ ] `ReactiveWithTracking.flush` calls `flushEnd` in `finally` (code review).
- [ ] Readme `flush` section lists all five ordering guarantees, quotes the cycle error message, and lists the Behaviour Changes (review against Design).
- [ ] Agent-kit search for "defer the signal set" advice done; hits removed or "none found" recorded in Implementation Results.
- [ ] Phase 4 grep covers (a) self-writes, (b) divergent object-valued cycles, (c) self-reading computed signals; every hit has a verdict.
- [ ] No CHANGELOG file created; no `package.json` version changed.
- [ ] Tests 1-3, 5-10 red before Phase 2; all green after.
- [ ] All pre-existing reactive tests pass unchanged (no expectation edited).
- [ ] `yarn test` at repo root passes; any newly failing consumer test is analysed (real self-cycle vs. regression) and recorded in Implementation Results, not silenced.
- [ ] `yarn confirm` passes.

## Scope Pre-Mortem

- **Hidden self-cycles in consumer code** start throwing. Mitigation: Phase 4 grep of jay's own packages for self-incrementing reactions, plus full test run; the error names the reaction indices; readme and this log record it.
- **Performance:** normal flushes add one field write per run and one boolean check per trigger. No array scans added.
- **Cross-instance ping-pong through pairing** is not guarded; it was already unbounded recursion before this change. Out of scope.
- **Tracing output** shows reactions running twice in a flush, which may surprise readers of trace logs. Acceptable; no tracer change.
- **Scope creep temptation:** topological ordering, configurable cap, dev-only warnings. All deferred.

## Trade-offs

- Gain correctness (no dropped updates, `toBeClean()` means clean) at the cost of possible extra reaction runs in the rare backward case.
- Throwing on cycles is louder than today's silent stop; it can surface latent consumer bugs as exceptions.
- Hard-coded cap of 100 is simple; not tunable.

## Feedback Loop (jay-feedback decision)

**Neither a validation nor an agent-kit guide.** The fix removes the trap instead of documenting it: after this change, setting a signal from any reaction is correct regardless of creation order, so there is no "do it this way" rule for agents to learn, and runtime reaction order cannot be checked deterministically by `jay-stack validate` at build time. The cycle case fails loudly at runtime with an actionable message, which is the feedback. If an agent-kit file currently recommends deferring signal sets as a workaround, the implementer removes that advice in Phase 3.
