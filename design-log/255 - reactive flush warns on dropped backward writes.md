# Design Log #242 — Reactive Flush Warns on Dropped Backward Writes

## Status

**[Implemented]** — implemented 2026-12-06 (see Implementation Results). Design history: 2026-12-01, redesigned 2026-12-06, revised 2026-12-06 after independent review (component reaction order, internal message module, writer attribution, dedup scope), revised again 2026-12-06 after a second review (dedup consumed at report time, report after the wipe, writer walk, stuck-after-throw tests kept under DL #243, test plan). Approved after four independent review rounds.

## Decision Record

Decided 2026-12-06, per framework expert review of the first version of this log (multi-pass flush):

- **Dropping a backward mark within one flush is by design.** `flush()` makes exactly one forward pass. That single pass is what guarantees a flush terminates when reactions form cycles (`setB(a()+1)` / `setA(b()+1)`, or a self-write `setN(n()+1)`). The multi-pass fix is rejected (see Rejected Alternative).
- **The defect is that the drop is silent and undocumented.** This log makes it visible (a console warning naming the reactions) and documented (reactive readme + agent-kit guide).
- **The stuck-after-throw bugs** (former D3) are out of scope; they are captured in Design Log #243 (reactive stays usable after a reaction throws), and their reproduction tests stay in the suite as honest red tests referencing it (see Scope Pre-Mortem).

## Decisions for the Implementer (TL;DR)

1. **`flush()` semantics unchanged.** One forward pass over `batchedReactionsToRun` (`packages/runtime/reactive/lib/reactive.ts:181-183`); the end-of-flush reset (`:189`) keeps wiping backward marks.
2. **Detect, at trigger time, in O(1).** New private field `flushCursor` (index of the reaction currently run by `flush`, `-1` otherwise), written in the flush loop. In `triggerReaction` (`:116-122`): `if (this.inFlush && index <= this.flushCursor) this.recordBackwardMark(index)`. `index == flushCursor` counts (a reaction re-marking itself is dropped too). The **writer** reported is the nearest entry of the module-level `runningReactions` stack (`:19-27`) that belongs to this reactive, found by walking from the top down; if none, `flushCursor` (see Design, "Writer attribution").
3. **Report once per flush, at its normal end, after the wipe.** After `batchedReactionsToRun = []` (`:189`) and `dirtyResolve` (`:190`), still inside the normal-completion path of the `try`, take the recorded marks, drop same-flush duplicates and already-reported pairs, call `protected reportDroppedBackwardWrites(drops: DroppedBackwardWrite[])`, and only after it returns add the reported keys to the dedup set. The `finally` always clears the recorded list. Not reported when a reaction throws (marks then survive to the next flush today, so nothing is dropped). Reporting after the wipe means a throwing `console.warn` or override cannot leave reaction marks behind, and a throw before the keys are added consumes no key.
4. **Mechanism: `console.warn` from the base `Reactive`**, overridable by subclasses through the protected method. No new public API, no handler registry. Precedent: the runtime already warns unconditionally (`packages/runtime/runtime/lib/hydrate.ts:94`, `:167`).
5. **Always on (no dev/prod switch).** jay has no development gating to reuse: a grep of `packages/**/*.ts|js` (excluding `dist`, `node_modules`) for `NODE_ENV`, `import.meta.env`, `__DEV__` finds nothing (✅ verified 2026-12-06). The only opt-in dev facility is `@jay-framework/reactive/tracing` (readme "Reactive Tracing"), which is too rarely enabled to carry a correctness warning. Production cost: one integer compare per trigger while in flush, one field write per reaction run, nothing allocated unless a backward write happens. See Q&A for why not to add `NODE_ENV` gating.
6. **Dedup:** each `(reader, writer)` index pair warns at most once per `Reactive` instance. At record time only `reportedBackwardWrites?.has(key)` is checked (no allocation, no insert): an already-reported pair is skipped. The key is **added at report time only**, on normal completion, so a flush that throws never suppresses a later real drop of the same pair. The set is allocated lazily on the first report. A component re-rendering keeps one warning, not one per flush; N instances of the same buggy component warn N times (see Trade-offs).
7. **Message** (base class):
   `[jay reactive] reaction #0 was re-triggered by reaction #1 during the same flush and will not re-run until it is triggered again: reactions run once per flush, in creation order. Derive the value with createMemo (or pass a getter to createSignal) instead of setting it from an effect, or create the writing reaction before the reading one.`
   The message is built by `droppedBackwardWriteMessage(reader, writer)` in a new internal module `lib/dropped-backward-write.ts`, **not** re-exported from `lib/index.ts` (which is `export * from './reactive'`). `ReactiveWithTracking` overrides `reportDroppedBackwardWrites` to add its reactive name and the Roman reaction names it already uses (`formatReactionName`, `reactive-with-tracing.ts:140-142`).
8. **Readme:** new `## Reaction ordering` section in `packages/runtime/reactive/readme.md`, after `## flush` (`readme.md:160`).
9. **Agent-kit:** add an "Effects must not write signals that earlier memos/effects read — derive instead" subsection to `packages/jay-stack/stack-cli/agent-kit-template/developer/component-state.md` (`## createEffect`, `:70`) and the same subsection to `agent-kit-template/plugin/component-state.md`. The two files must stay in sync (same subsection text); the implementer edits both in the same change. The hazards are (a) an effect writing a signal read by a memo/effect declared **earlier in the constructor**, and (b) a reaction created **after** the constructor (see Component reaction order) writing a signal read by the render or by any constructor reaction. No `jay-stack validate` rule (runtime order, not statically knowable).
10. **Tests:** in `describe('flush settles backward updates (DL #242)')` (`test/reactive.test.ts:1090`), delete the 8 multi-pass tests (`:1136`, `:1150`, `:1165`, `:1180`, `:1222`, `:1263`, `:1280`, `:1352`). Move the 2 stuck-after-throw tests (`:1311`, `:1393`) unchanged in body into a new `describe('reactive stays usable after a reaction throws (DL #243)')`, kept as honest red tests (no `it.fails`, no skip). Add `describe('backward writes within a flush (DL #242)')` with the **10** tests of the Reproduction Test Plan.

## Background

`@jay-framework/reactive` is the signal/reaction core used by the Jay runtime (7 packages depend on it: runtime, component, secure, jay-4-react, ui-kit, markdown, data-files). A `Reactive` owns an indexed list of reactions; index = creation order (`createReaction`, `:128-134`). Setters mark dependent reactions in `batchedReactionsToRun` (`:116-122`); `flush()` runs marked reactions in ascending index order (`:181-183`). Flushes happen at the end of `batchReactions` (`:136-147`), on the `setTimeout(0)` auto-batch (`:149-158`), on explicit `flush()`, and on `enable()` (`:200-203`). In `@jay-framework/component`, `createMemo` and `createEffect` are reactions on the component's `Reactive`.

**Component reaction order** (✅ verified, `packages/runtime/component/lib/component.ts`): `makePropsProxy` (`:144`, body from `:256`) creates only signals, no reactions; `comp(propsProxy, refs, …)` runs at `:156`, so every user `createEffect` (`hooks.ts:32`), `createMemo` (`hooks.ts:68`) and mapped-array reaction (`hooks.ts:141`) gets the lowest indices, in declaration order; the render reaction is created after it (`:170`), and the mount reaction of `mkMounts` (`:103`) after that (`mkMounts` called at `:186`). So the render reaction always runs **after** every user reaction: an effect writing a signal the render reads is a forward write and is seen in the same flush. Inside the constructor, the only backward hazard is an effect writing a signal read by a memo/effect declared **earlier** (or by itself). **Reactions created after the constructor** — `createEffect`/`createMemo` called from an event handler or an async callback, or `createSignal(getter)` after construction (a getter signal is a reaction, `reactive.ts:104-108`) — get indices **higher than the render's**, so their writes to signals read by the render or by any constructor reaction are backward and dropped.

All `reactive.ts` citations are ✅ verified against branch `reactive_flush_ordering` (2026-12-06).

Related logs: #06 state management, #31 rename createState to createSignal, #32 Reactive Pairing fixes.

## Problem

A reaction created early can read a signal that a reaction created later writes. The write is dropped, silently:

```ts
const [a, setA] = reactive.createSignal(1);
const [b, setB] = reactive.createSignal(0);
reactive.createReaction(() => seen.push(b())); // reaction 0
reactive.createReaction(() => setB(a() * 10)); // reaction 1 writes what 0 reads
reactive.flush(); // seen = [0, 10]
reactive.batchReactions(() => setA(2)); // b() === 20, seen stays [0, 10]
```

Trace (batch path):

1. `batchReactions` sets `inBatchReactions = true` (`:138`), runs `setA(2)` → `setter` (`:70-79`) → `triggerReactions` (`:56-68`) → `triggerReaction(1, …)` → `batchedReactionsToRun[1] = FULL`.
2. `finally` → `flush()` (`:143`). `inFlush = true` (`:179`). Index 0 unmarked; index 1 runs.
3. Reaction 1 calls `setB(20)` → `triggerReaction(0, …)` → `batchedReactionsToRun[0] = FULL`. Cursor is past 0.
4. Loop ends; `:189` wipes the mark. Nothing warns, nothing is scheduled.

The auto-batch and explicit-flush paths lose it the same way (`ScheduleAutoBatchRuns` is a no-op or cancelled by `:184-188`). The readme does not mention ordering at all (`readme.md` sections: createSignal, createReaction, batchReactions, toBeClean, flush, enable & disable, MeasureOfChange, enablePairing). Authors find out by debugging stale UI.

## Prior Art / Adjacent Mechanisms

| Mechanism                                 | Where                                         | Relevance                                                                                                                                                                                                                                      |
| ----------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Single forward scan                       | `reactive.ts:181-183`                         | Consumes forward marks in the same pass; terminates by construction. Kept. Detection hooks here (`flushCursor`).                                                                                                                               |
| `triggerReaction`                         | `reactive.ts:116-122`                         | Single choke point for every mark (local and paired). Detection point.                                                                                                                                                                         |
| `ReactiveTracer` + `ReactiveWithTracking` | `reactive-with-tracing.ts:12-110`, `:144-207` | Opt-in, logs every trigger/flush. Already shows backward triggers to someone reading the trace, but only when tracing is imported and never flags them as dropped. Reused for naming via the protected override, not as the reporting channel. |
| Runtime `console.warn`                    | `runtime/lib/hydrate.ts:94`, `:167`           | Unconditional, `[jay …]`-prefixed warning precedent. Followed.                                                                                                                                                                                 |
| Dev/prod gating                           | none in repo (✅ grep)                        | Nothing to reuse; see Q&A.                                                                                                                                                                                                                     |
| Preact Signals / Vue / Solid              | external (⚠️ from public docs)                | Drain-until-stable with a cycle guard. Considered and rejected for jay (Rejected Alternative). Vue additionally warns in dev on recursive updates — the warning-not-fixing stance here is closer to that.                                      |

## Null Hypothesis

- **Do nothing / docs only.** Docs alone leave the failure silent; the agent or human who never read the ordering section still debugs stale UI. A warning at the exact moment, naming both reactions, is the cheapest feedback that cannot be skipped. Docs are added too.
- **Use the existing `ReactiveTracer` hooks only.** Requires opting into tracing, which nobody does until they already suspect the reactive. Rejected as the channel; used for richer names.
- **A configurable handler (`setDroppedBackwardWriteHandler`).** New public API with no second use case; tests can spy on `console.warn`. Rejected; the protected method is the extension point.
- **`console.warn` from `Reactive`.** Suffices. Chosen.

## Questions and Answers

**Q: Why not gate on `process.env.NODE_ENV !== 'production'`?**
A: Nothing in jay uses it today (✅ grep), so it would be a new convention for one call site. It also throws `ReferenceError: process` when the package is loaded unbundled in a browser unless guarded with `typeof process`, and relies on each consumer's bundler to define it. The warning only fires on a real bug, is deduped, and costs nothing when no backward write happens, so always-on is acceptable. ⚠️ Open for approval: if product wants production silence, the follow-up is a repo-wide dev flag (own log), not a one-off here.

**Q: Is a warned drop always a bug?**
A: Almost always. Two shapes: (a) a later reaction writes what an earlier one reads — the reader shows a stale value; (b) a self-write `setN(n() + 1)` — it is warned too (`index == cursor`); today it runs once per external trigger, which is rarely intended. A converging self-write that sets the same value (`setX(clamp(x()))` with `x` already clamped) does not trigger (`setter` ignores `===`, `:73-76`), so it does not warn.

**Q: Why report at the end of the flush, not inside `triggerReaction`?**
A: The mark is only dropped when the flush completes normally (`:189`). If a reaction throws, `:189` is skipped and the mark runs on the next flush, so warning then would be false. Reporting once per flush also batches several drops into one call.

**Q: Does a `createMemo` that reads its own getter inside its computation warn?**
A: Yes. The memo's getter is a signal written by the memo's own reaction (`hooks.ts:66-72`); reading it inside the computation tracks it, and the write re-triggers the same reaction (`index == flushCursor`), so it is reported as a self-write (reader = writer). This is correct: the second run is dropped today. Use the `prev` argument of `computation(prev)` instead of reading the getter.

**Q: Can an effect writing a signal the render reads cause a drop?**
A: Not for an effect declared in the constructor: render is created after `comp(...)` returns (Component reaction order), so it has a higher index than every constructor reaction; the write is forward and render sees it in the same flush (still better as a memo, but no warning). Yes for a reaction created **after** the constructor (event handler, async callback, `createSignal(getter)` after construction): it has a higher index than render, so its write to a signal render reads is dropped and warned.

**Q: Paired reactives?**
A: A paired trigger (`:62-66`) goes through the target's `triggerReaction`, so it is covered if the target is mid-flush. Tested (Reproduction Test Plan, test 9); flush behaviour unchanged.

**Q: Does `disable()` mid-flush matter?**
A: No; the loop runs to the end as today and drops are reported the same way.

## Design

### `packages/runtime/reactive/lib/reactive.ts`

```ts
export interface DroppedBackwardWrite {
    readerIndex: number;   // the reaction whose mark was dropped
    writerIndex: number;   // the reaction running when the mark arrived
}

// module-level, outside the class
const backwardWriteKey = (readerIndex: number, writerIndex: number) => `${readerIndex}<${writerIndex}`;

// inside class Reactive: new private/protected fields and methods
private flushCursor = -1;
private backwardMarks: DroppedBackwardWrite[] = [];
private reportedBackwardWrites: Set<string> | undefined;

protected triggerReaction(index, measureOfChange, paired) {
    if (!this.inBatchReactions && !paired) this.ScheduleAutoBatchRuns();
    if (this.inFlush && index <= this.flushCursor) this.recordBackwardMark(index);
    this.batchedReactionsToRun[index] = Math.max(/* unchanged */);
}

flush() {
    if (this.inFlush || this.disabled) return;
    this.inFlush = true;
    try {
        for (let index = 0; index < this.batchedReactionsToRun.length; index++)
            if (this.batchedReactionsToRun[index]) {
                this.flushCursor = index;
                this.runReaction(index, this.batchedReactionsToRun[index]);
            }
        // auto-batch clear :184-188 unchanged
        this.batchedReactionsToRun = [];         // :189, the drop happens here
        this.dirtyResolve && this.dirtyResolve();
        this.reportNewBackwardWrites();          // after the wipe, normal completion only
    } finally {
        this.flushCursor = -1;
        this.backwardMarks.length = 0;           // a throw keeps the marks pending, nothing dropped
        this.inFlush = false;
        // reactivesToFlush unchanged :193-196
    }
}

private recordBackwardMark(readerIndex: number) {
    const writerIndex = this.currentWriterIndex();
    if (this.reportedBackwardWrites?.has(backwardWriteKey(readerIndex, writerIndex))) return; // read only
    this.backwardMarks.push({ readerIndex, writerIndex });
}

private currentWriterIndex(): number {
    for (let depth = runningReactions.length - 1; depth >= 0; depth--) {
        const [reactive, reactionIndex] = runningReactions[depth];
        if (reactive === this) return reactionIndex;
    }
    return this.flushCursor;
}

private reportNewBackwardWrites() {
    if (this.backwardMarks.length === 0) return;
    const drops = this.uniqueUnreportedDrops();   // filters same-flush duplicates
    this.backwardMarks.length = 0;
    this.reportDroppedBackwardWrites(drops);
    const reported = (this.reportedBackwardWrites ??= new Set());
    drops.forEach(({ readerIndex, writerIndex }) => reported.add(backwardWriteKey(readerIndex, writerIndex)));
}

private uniqueUnreportedDrops(): DroppedBackwardWrite[] {
    const seenKeys = new Set<string>();
    return this.backwardMarks.filter(({ readerIndex, writerIndex }) => {
        const key = backwardWriteKey(readerIndex, writerIndex);
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
    });
}

protected reportDroppedBackwardWrites(drops: DroppedBackwardWrite[]) {
    drops.forEach(({ readerIndex, writerIndex }) =>
        console.warn(droppedBackwardWriteMessage(`#${readerIndex}`, `#${writerIndex}`)));
}
```

Dedup note: record time only **reads** the set, so an already-reported pair costs one key string and no push. A pair is **added** only after `reportDroppedBackwardWrites` returns on a normally completed flush. A throwing flush therefore adds nothing (the `finally` clears `backwardMarks`), and a later real drop of the same pair still warns (test 7). Same-flush duplicates (one writer re-marking the same reader several times, or a pair not yet reported recorded twice) are pushed more than once and filtered by `uniqueUnreportedDrops`. All of this runs only on the buggy path.

Report placement: the report runs after the wipe (`:189`) and `dirtyResolve` (`:190`). If `console.warn` or a subclass override throws, the exception leaves `flush` with the reaction marks already wiped and `dirty` already resolved (no stuck state added by this design), `backwardMarks` cleared by `finally`, and no key added, so the pair can warn again later.

**Writer attribution.** `flushCursor` names the reaction `flush` is running, which is wrong in two cases: (a) a reaction created mid-flush runs immediately inside `createReaction` (`:128-134`, via `runReaction` `:164-175`) at a new, higher index; (b) another reactive's reaction is running inside one of ours, possibly itself nested inside a reaction of ours created mid-flush. The module-level `runningReactions` stack (`:19-27`, pushed/popped in `runReaction`) holds `[Reactive, index]` for every running reaction, so walk it from the top down to the nearest entry belonging to this reactive and use its index — the innermost reaction of ours that is running, correct for (a) and for (b) at any depth. Fallback `flushCursor` only if no entry is ours (a write from outside any of our reactions, e.g. a paired reactive's reaction triggered while we are mid-flush). This is the same walk the getter already does (`:88-102`); depth is the nesting of running reactions, small in practice, and it runs only on the buggy path. The **reader** condition stays `index <= flushCursor` (that is what decides whether the mark is dropped).

### `packages/runtime/reactive/lib/dropped-backward-write.ts` (new, internal)

Exports `droppedBackwardWriteMessage(reader: string, writer: string): string` producing the TL;DR 7 text. Imported by `reactive.ts` and `reactive-with-tracing.ts`; **not** re-exported from `lib/index.ts`, so it is not public. `DroppedBackwardWrite` (the interface) stays in `reactive.ts` and is public through `export *` — it is the parameter type of the protected `reportDroppedBackwardWrites`, which subclasses outside the package may override.

### `packages/runtime/reactive/lib/reactive-with-tracing.ts`

Override `reportDroppedBackwardWrites` to warn with `${this.name} - ${formatReactionName(readerIndex)}` / `… writerIndex` (e.g. `A - I` re-triggered by `A - II`), matching the tracer's existing names.

### Diagram

```mermaid
flowchart TD
    T[triggerReaction index] --> C{inFlush and index <= flushCursor?}
    C -- yes --> R[record reader, writer]
    C -- no --> M[mark as today]
    R --> M
    F[flush: forward pass, cursor = index] --> E{completed normally?}
    E -- yes --> W[wipe marks, then warn unreported pairs once and remember them]
    E -- throw --> K[clear records; marks stay pending]
```

### Readme: `## Reaction ordering` (after `## flush`, `readme.md:160`)

Content, short:

- Reactions run in creation order, at most once per flush.
- A signal set by a reaction is seen in the same flush only by reactions created **after** the writer. A reaction created **before** it does not see the new value until something triggers it again (the reactive warns `[jay reactive] reaction #i was re-triggered by reaction #j …`).
- Why: one forward pass per flush guarantees that a flush terminates even when reactions form a cycle (`setB(a()+1)` / `setA(b()+1)`, or `setN(n()+1)`).
- Patterns, with ✅/❌ examples:
  - ✅ Derive: `createSignal(() => clamp(raw()))` (getter form, `reactive.ts:104-108`) or `createMemo` in components, instead of an effect that sets a signal.
  - ✅ If a reaction must write, create it before the reactions that read what it writes.
  - ❌ A reaction that normalizes a signal an **earlier-created** reaction already read. In components: an effect writing a signal read by a memo/effect **declared earlier in the constructor**. The render reaction is created after the constructor returns, so it is never the earlier reader of a constructor effect's write; but reactions created **later** — in event handlers, async callbacks, or `createSignal(getter)` after construction — get higher indices than the render, so their writes to signals read by the render or by constructor reactions are dropped.

### Agent-kit guide (`developer/component-state.md`, under `## createEffect`)

New subsection "Don't set signals from effects — derive them":

- `createMemo` / `createEffect` run once per update, in creation order. Those **declared in the constructor** run in declaration order; the render is created after the constructor returns, so it runs after all of them. An effect that sets a signal read by a memo or effect declared **earlier** in the constructor (or by itself) is not seen by that reader in that update; the console shows `[jay reactive] reaction #i was re-triggered by reaction #j …`.
- Create memos and effects in the constructor. A reaction created later — `createEffect`/`createMemo` inside an event handler or async callback, or `createSignal(() => …)` after construction — gets a higher index than the render, so when it writes a signal read by the render or by an earlier reaction, that write is dropped for the update and warned.
- Prefer `createMemo` (or `createSignal(() => …)`) for any value computed from other signals. Use effects for side effects outside the reactive graph (DOM, timers, subscriptions); an effect that sets a signal from an external event callback (as in the existing resize example) is fine, because the set happens outside the flush.
- ❌/✅ pair:
  ```ts
  // ❌ the memo is declared first and reads total; the effect below sets it — the memo stays stale
  const label = createMemo(() => `Total: ${total()}`);
  createEffect(() => setTotal(price() * qty()));
  // ✅ derive
  const total = createMemo(() => price() * qty());
  const label = createMemo(() => `Total: ${total()}`);
  ```
- Inside `createMemo`, use the `prev` argument, not the memo's own getter (reading it self-triggers and warns).

The same subsection goes verbatim into `agent-kit-template/plugin/component-state.md`; the two files must stay in sync.

## Rejected Alternative — Multi-pass flush (loop until stable)

The first version of this log proposed looping forward passes while backward marks occurred, with a 100-pass guard that throws (the Preact/Vue/Solid pattern), plus clearing each mark before running and restoring a thrower's mark.

Rejected per framework expert review: the single forward pass is jay's termination guarantee. Multi-pass turns every existing cycle — including self-writes that today run once and stop — into either up to 100 re-runs and a thrown error, or a hang without the guard, which is a breaking behaviour change across all reactive consumers for a case that is better avoided by deriving values. Making the drop loud keeps termination and points the author at the fix.

Of the 10 reproduction tests written for it (on this branch), the 8 that pin multi-pass semantics are removed (TL;DR 10), including `:1352` "should retry only the throwing reaction on the next flush": that test pins which reactions re-run on the flush after a throw, a multi-pass retry-policy choice, not a defect. The 2 stuck-after-throw tests (`:1311`, `:1393`) reproduce real pre-existing bugs and are kept, moved under Design Log #243.

## Reproduction Test Plan

File `packages/runtime/reactive/test/reactive.test.ts`.

**Remove** from `describe('flush settles backward updates (DL #242)')` (`:1090`) the 8 multi-pass tests (`:1136`, `:1150`, `:1165`, `:1180`, `:1222`, `:1263`, `:1280`, `:1352`), then the emptied describe and its now-unused helpers.

**Move** `:1311` (`should flush later batches after a reaction throws inside a batch`) and `:1393` (`should keep auto-batching and resolve dirty after a reaction throws in the auto-batch flush`) into a new `describe('reactive stays usable after a reaction throws (DL #243)')`. Bodies and assertions unchanged; doc comments updated to say `Found in: Design Log #243` and to drop the references to the old open decisions D2/D3. They stay **red** (plain `it`, no `it.fails`, no skip) until DL #243 is implemented. `:1311`'s expectation that the throwing reaction re-runs once on the next flush holds under today's single pass (a throw skips the wipe at `:189`, so its mark is still pending).

**Add** `describe('backward writes within a flush (DL #242)')` with 10 tests. Setup per test:

- `beforeEach`: `warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})`.
- `afterEach`: `warnSpy.mockRestore()`; `vi.clearAllTimers()`; `vi.useRealTimers()` (tests 6 and 7 use fake timers, so a pending auto-batch timer never leaks).
- Helper `mkBackwardWriteSetup(reactive = new Reactive())` returns `{ reactive, setA, b, seen, control }`: signals `a = 1`, `b = 0`; reaction 0 `seen.push(b())`; reaction 1 `setB(a() * 10); if (control.shouldThrow) throw new Error('boom')` with `control = { shouldThrow: false }`; then `reactive.flush()`, asserts `seen` equals `[0, 10]`, and calls `warnSpy.mockClear()`. Every test builds its own instance; none is shared.

`MSG(reader, writer)` below denotes the full TL;DR 7 string with the given names, written out literally in each test (the test does not import the internal `droppedBackwardWriteMessage`).

Test 1 is a characterization test of **intended** behaviour (comment: "Intended behaviour per Design Log #242: one forward pass per flush; this pins it, it is not a bug"). Red tests carry the bug doc comment (Bug: backward write dropped silently; Expected: one warning; Actual: none; Found in: Design Log #242).

1. `should not re-run an earlier reaction within the same flush (single pass, by design)` — `batchReactions(() => setA(2))`; expect `seen` toEqual `[0, 10]` and `b()` returns `20`. Green today; must stay green.
2. `should warn once when a later reaction writes a signal an earlier reaction read` — same act; expect `warnSpy` called exactly once with `MSG('#0', '#1')`. Red.
3. `should not warn again for the same reader and writer` — `batchReactions(() => setA(2))` then `batchReactions(() => setA(3))`; expect exactly 1 call. Red (0 calls).
4. `should warn when a reaction re-triggers itself` — own reactive: signals `n = 0`, `started = false`; reaction 0 `if (started()) setN(n() + 1)`; `flush()`; `batchReactions(() => setStarted(true))`; expect exactly one call with `MSG('#0', '#0')` and `n()` equals `1` (single run, by design). Red.
5. `should not warn for forward writes` — own reactive: reaction 0 `setB(a() * 10)`, reaction 1 `seen.push(b())`; `flush()`; `batchReactions(() => setA(2))`; expect `seen` toEqual `[10, 20]` and `warnSpy` not called. Green today; must stay green.
6. `should not warn when a reaction throws during the flush` — helper setup; `vi.useFakeTimers()` before the helper; `control.shouldThrow = true`; `setA(2)` (outside a batch, so the batch path's stuck `inBatchReactions` is not involved); `expect(() => reactive.flush()).toThrow('boom')`; expect `warnSpy` not called (reaction 0's mark is still pending, not dropped). Green today; must stay green (guards against reporting on the throw path).
7. `should still warn for a pair after an earlier flush with that pair threw` — continues test 6's arrangement in one test: after the throwing `flush()`, `control.shouldThrow = false`; `reactive.flush()` (runs the pending marks: reaction 0 sees `20`, reaction 1 sets `b` to `20` unchanged, no backward write); expect `warnSpy` not called; then `setA(3)`; `reactive.flush()` (reaction 1 sets `b = 30`, reaction 0's mark is dropped); expect `warnSpy` called exactly once with `MSG('#0', '#1')`. Uses explicit `flush()` for determinism (the auto-batch is not stuck: the second, successful flush resets `isAutoBatchScheduled`, `reactive.ts:184-188`). Red before implementation (no warning exists); it would also be red under a design that adds the key at record time (the throwing flush consumed it), and is green under this design.
8. `should attribute the write to a reaction created mid-flush` — helper-like own reactive: `a = 1`, `b = 0`; reaction 0 `seen.push(b())`; reaction 1 reads `a()` and, the first time `a() === 2`, calls `reactive.createReaction(() => setB(a() * 10))` (becomes reaction 2 and runs immediately inside reaction 1); `flush()`; `batchReactions(() => setA(2))`; expect exactly one call with `MSG('#0', '#2')` (not `#1`, which `flushCursor` alone would report). Red.
9. `should warn for a backward write that arrives through a paired reactive` — `source = new Reactive()`, `target = new Reactive()`, `target.enablePairing(source)`; `[x, setX] = source.createSignal(0)`; `[a, setA] = target.createSignal(1)`; target reaction 0 `seen.push(x())` (paired dependency); target reaction 1 `setX(a() * 10)`; `target.flush()`; clear spy; `target.batchReactions(() => setA(2))`; expect exactly one call with `MSG('#0', '#1')` (the paired trigger reaches `target.triggerReaction` while target is mid-flush, `reactive.ts:62-66`). Red.
10. `should name reactions in the tracing reactive's warning` — `mkBackwardWriteSetup(new ReactiveWithTracking('A', new ReactiveTracer()))`; `batchReactions(() => setA(2))`; expect exactly one call with the full literal string:
    `[jay reactive] reaction A - I was re-triggered by reaction A - II during the same flush and will not re-run until it is triggered again: reactions run once per flush, in creation order. Derive the value with createMemo (or pass a getter to createSignal) instead of setting it from an effect, or create the writing reaction before the reading one.`
    `new ReactiveTracer()` has no console flush argument, so the tracer prints nothing and the only `console.warn` call is ours. Red.

Totals: tests 1, 5, 6 green before implementation; 2, 3, 4, 7, 8, 9, 10 red; the 2 moved DL #243 tests red before and after this log (they turn green only with DL #243).

Not tested: production silence — the design has no dev/prod switch (TL;DR 5); if the Q&A open item is decided the other way, a test is added then.

All pre-existing tests (the ~41 before `:1090`) stay green unchanged.

## Implementation Plan

Phase 1: Remove the 8 multi-pass tests; move the 2 stuck-after-throw tests into the DL #243 describe; add the 10 tests above; run `yarn vitest run` in `packages/runtime/reactive`; expect 2, 3, 4, 7, 8, 9, 10 and the 2 DL #243 tests red; 1, 5, 6 and all pre-existing green.
Phase 2: Implement `reactive.ts`, `dropped-backward-write.ts` and `reactive-with-tracing.ts` changes. All 10 DL #242 tests green; the 2 DL #243 tests stay red (expected, not this log's scope).
Phase 3: Readme `## Reaction ordering`; the same subsection in `agent-kit-template/developer/component-state.md` and `agent-kit-template/plugin/component-state.md` (kept in sync, diffed against each other before finishing). Then `grep -rn -A4 "createEffect" packages/jay-stack/stack-cli/agent-kit-template/` and inspect every hit (known candidates: `developer/` and `plugin/` `component-state.md`, `component-refs.md`, `component-data.md`, `plugin/component-context.md`) for an effect body that calls a setter synchronously; rewrite each as `createMemo` and list the files in Implementation Results.
Phase 4: `yarn build`, `yarn test` at repo root; any new `[jay reactive]` warning in consumer test output is listed in Implementation Results with a verdict (real backward write to fix in a follow-up, or false positive = design bug). Then `yarn confirm`. Watch item: a paired setter adds the target to the source's `reactivesToFlush` (`reactive.ts:65`), and the source may never flush (existing behaviour, harmless); not a finding of this log.
Phase 5: Implementation Results; status and index to `[Implemented]`.

## Verification Criteria

- [ ] Single pass kept — test 1 and all pre-existing tests unchanged.
- [ ] Warning fires once per pair with the exact message — tests 2, 3, 4, 9, 10.
- [ ] No warning for forward writes or when a reaction throws; a throwing flush does not suppress a later real drop — tests 5, 6, 7.
- [ ] No allocation on the no-drop path, and none for an already-reported pair beyond the key string (code review: record time only reads the set, keys added after report, `backwardMarks` reused, set lazy).
- [ ] Report runs after the wipe and `dirtyResolve`, on normal completion only (code review).
- [ ] Writer attribution walks the running-reaction stack to the nearest entry of this reactive, fallback `flushCursor` — test 8 and code review.
- [ ] The 2 stuck-after-throw tests exist under the DL #243 describe, red, unchanged in body.
- [ ] Readme ordering section and agent-kit subsection present in both `developer/` and `plugin/` `component-state.md`, identical (review against Design).
- [ ] Public surface change is exactly: the exported `DroppedBackwardWrite` interface and the protected `Reactive.reportDroppedBackwardWrites` method. `droppedBackwardWriteMessage` lives in `lib/dropped-backward-write.ts` and is not reachable from `lib/index.ts`. No version bump, no CHANGELOG (none exists).
- [ ] `yarn test` and `yarn confirm` pass; consumer warnings recorded.

## Scope Pre-Mortem

- **Stuck-after-throw bugs — out of scope, own log.** A throw in `batchReactions` leaves `inBatchReactions = true` (`:142-146`); a throw in the auto-batch flush leaves `isAutoBatchScheduled = true` (`:184-188` skipped); `dirty` never resolves (`:190` skipped). They were in scope only because the multi-pass guard added a new throw path. This design adds no throw, so they are unrelated pre-existing defects; mixing them in would enlarge review of a now-tiny change. Captured in Design Log #243; their red tests (`:1311`, `:1393`) stay in the suite under a DL #243 describe. The former `:1352` test is deleted: it pinned multi-pass retry semantics, not a bug.
- **Consumers that already rely on a backward write** will start warning in the console. Intended; Phase 4 lists jay's own hits.
- **Cross-instance pairing ping-pong** — unchanged, out of scope.
- **Production noise** — bounded by dedup per `Reactive` instance; a list of 100 instances of one buggy component warns 100 times. Open Q&A item covers silencing.

## Trade-offs

- Keeps termination and existing behaviour; costs a console warning instead of a fix — the author still has to restructure code.
- Always-on warning: no build-config dependency, but visible in production consoles when a bug exists.
- Index-based names in the base class are terse; full names need tracing.
- **Dedup per instance, not global.** A global set would need a key stable across instances of the same component; the base `Reactive` has none (indices repeat across unrelated components, so an index-pair key would suppress real, different bugs). Per-instance repetition is visible but bounded by the number of instances with the bug, and each repeat is the same line, so it reads as one issue. Revisit with a component-name key if consumers report noise.

## Feedback Loop (jay-feedback decision)

- **Agent-kit guide: yes** — `developer/component-state.md` "Don't set signals from effects — derive them" (Design). This is a "do it this way" rule agents must learn because the runtime deliberately won't fix it.
- **Validation: no.** Whether an effect writes a signal read by an earlier reaction depends on runtime creation order and on dependencies re-tracked on every run (`runReaction`, `:164-175`; getter tracking `:88-102`); `jay-stack validate` sees contracts and jay-html, not the reaction graph of `page.ts`/component code. A static lint for "setter called inside `createEffect`" would flag legitimate event-callback sets (the guide's own resize example) and miss indirect writes. The runtime warning is the deterministic check.

## Implementation Results

Implemented 2026-12-06 on branch `reactive_flush_ordering`.

**Files:** `packages/runtime/reactive/lib/reactive.ts` (`DroppedBackwardWrite`, `flushCursor`, record/report/dedup, protected `reportDroppedBackwardWrites`), new internal `lib/dropped-backward-write.ts` (not re-exported from `lib/index.ts`), `lib/reactive-with-tracing.ts` (override with tracer names), `test/reactive.test.ts`, `readme.md` (`## Reaction ordering`), `agent-kit-template/developer/component-state.md` and `agent-kit-template/plugin/component-state.md` (identical subsection, verified with `diff`).

**Tests (reactive package):**

- Phase 1 (before `lib/` changes): 44/53 passed — tests 1, 5, 6 green; 2, 3, 4, 7, 8, 9, 10 red; the 2 DL #243 tests red. Matches the plan.
- Phase 2 (after): 51/53 passed — all 10 DL #242 tests green; the 2 DL #243 tests red (expected, Design Log #243 scope).

**Repo-wide:** `yarn build` passes (72 packages). All packages' tests (wsrun without exit-on-error): 4865 passed, 2 failed — the 2 DL #243 tests only. `yarn confirm`: rebuild and `build:check-types` pass; it stops at `test` on those 2 intentional red tests; `yarn format` run separately, no changes.

**Consumer warnings (Phase 4):** no `[jay reactive]` warning appears in any package's test output, including the runtime hydration tests that spy on `console.warn` (`hydrate-conditional.test.ts`, `coordinate-resolution.test.ts`), which pass unchanged. No backward writes found in jay's own consumers.

**Agent-kit grep (Phase 3):** every `createEffect` in `agent-kit-template/` inspected; the only setter call inside an effect is the resize example, which sets from an event callback (outside the flush). No rewrites needed.

**Deviations:**

- Test 8 guards the mid-flush `createReaction` with a `writerCreated` flag (the plan's "the first time `a() === 2`").
- The readme and agent-kit text additionally state plainly that a self-write such as `setN(n() + 1)` inside a reaction warns.
- The warning message is assembled from string fragments in `droppedBackwardWriteMessage`; the resulting text is exactly TL;DR 7 (asserted literally by tests 2 and 10).

**Demo:** the built package in a static page; one warning naming reader `#0` and writer `#1` after the first backward write, none for repeats (dedup).

**Noted, not fixed:** in `packages/runtime/component/lib/component.ts` around `:104` the `if (mounted)` check was flagged during review as a bug; out of scope for this log, to be captured separately.

### Verification Criteria — results

- [x] Single pass kept; [x] warning once per pair with exact message; [x] no warning for forward writes / throw, later drop still warns; [x] no allocation on the no-drop path; [x] report after wipe and `dirtyResolve`; [x] writer attribution via running-reaction stack; [x] DL #243 tests moved, red, bodies unchanged; [x] readme + both agent-kit files identical; [x] public surface: `DroppedBackwardWrite` + protected `reportDroppedBackwardWrites` only; [x] build/test/confirm as above (only DL #243 reds).

### Post-review fixes

Independent code review verdict: clean, non-blocking notes only. Addressed:

- `DroppedBackwardWrite`: field meanings moved from trailing comments into JSDoc.
- Readme "Reaction ordering": notes that detection runs only while the reader's reactive is flushing, so a write lost to ordering between paired reactives is not reported.
- `reactive.test.ts` DL #242 describe: `beforeEach` console spy replaced with a `spyOnConsoleWarn()` helper (repo testing standard).
- Agent-kit claim "reading the memo's own getter self-triggers and warns" now backed by a component test (`component.test.ts`, "should warn of a self-trigger when a memo reads its own getter"); the claim holds, wording unchanged.
- Not changed: repeated marks for one pair within a flush are deduped at report time; bounded, accepted.

### Stuck-after-throw tests moved out (2026-12-06)

The stuck-after-throw design log and its 2 red reproduction tests (referred to above as Design Log #243 and the DL #243 describe) were moved out of this branch to a separate effort, so this branch's test suite is fully green. References to #243 above are historical. Reactive tests on this branch after the move: all pass.
