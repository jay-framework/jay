# Design Log #262 — Reactive Tracing Logs Flush End After a Reaction Throws

## Status

**[Implemented]** — 2026-12-08. Follow-up to Design Log #254, which listed `ReactiveWithTracing` (class name in code: `ReactiveWithTracking`) as "not changed". Development-ready after two independent review rounds; implemented (see Implementation Results).

## Decisions for the Implementer (TL;DR)

1. **Goal:** when a reaction throws inside `ReactiveWithTracking.flush`, the tracer still logs `<name> - flush end` and its indentation returns to where it was before the flush. The exception still propagates unchanged.
2. **Change is one method** in `packages/runtime/reactive/lib/reactive-with-tracing.ts`: wrap `super.flush()` in `try { ... } finally { this.reactiveTracer.flushEnd(this.name); }` — the same shape as `createReaction` and `batchReactions` in that file already use.
3. **Log text on a throw is the ordinary `flush end`**, no new `flush threw` line. The reaction that threw is already logged by `createReaction`'s `finally`; the error itself reaches the caller.
4. **Not changed:** the tracer logging `flush!!!` / `flush end` even when `Reactive.flush` returns early (`inFlush` or `disabled`); `ReactiveTracer`'s API and log format; `reactive.ts`.
5. **Tests:** the two red tests `should log flush end and keep later trace lines unindented when a reaction throws in flush` and `should log both flush ends and keep later trace lines unindented when a paired reaction throws` in `packages/runtime/reactive/test/reactive.test.ts` (`describe('tracing stays balanced after a reaction throws (DL #262)')`) must turn green with no change to their expectations.
6. **Feedback loop:** neither agent-kit guide nor validation.

## Background

`@jay-framework/reactive` ships a second entry point, `@jay-framework/reactive/tracing` (`packages/runtime/reactive/package.json` exports `./tracing`; built from `lib/reactive-with-tracing.ts` per `vite.config.ts:11`). Importing it calls `setMkReactive` (`reactive-with-tracing.ts:238-243`) so that every `Reactive` the runtime creates is a `ReactiveWithTracking` that reports to one global `ReactiveTracer(true)` (`:224`), which prints each trace line with `console.debug`. The readme documents this as the way to debug reactive ordering (`packages/runtime/reactive/readme.md:281-287`); the examples carry a commented-out import (e.g. `examples/jay/counter/src/index.ts:1`), but it uses the old package name `'jay-reactive/tracing'`, not `@jay-framework/reactive/tracing`, so uncommenting it as-is would not resolve. Fixing the examples is out of scope here. Inside this repo the class is otherwise used only by `test/reactive.test.ts`, whose pairing tests assert on `tracer.log`.

Design Log #254 made `Reactive` recover after a reaction throws inside `flush()`. A thrown reaction is therefore now a recoverable event: the app keeps running, and with tracing on, it keeps tracing.

## Problem

`ReactiveWithTracking.flush` (`reactive-with-tracing.ts:201-205`):

```ts
flush() {
    this.reactiveTracer.flush(this.name);   // logs "flush!!!", ident += '  '
    super.flush();                          // may throw (DL #254: the throw propagates)
    this.reactiveTracer.flushEnd(this.name); // skipped on throw
}
```

What the tracer state does with an unmatched `flush`:

- `ReactiveTracer.flush` (`:78-81`) logs then adds two spaces to `ident`; `flushEnd` (`:83-86`) removes them and logs. `ident` is the **only** tracer state flush touches.
- On a throw, `flushEnd` is skipped, so `ident` stays two spaces deeper **for the lifetime of the tracer**. With the global tracer that is the whole page session: every later line (`doLog`, `:102-105`, and `completeReaction`, `:64`) is mis-indented, and each further throw adds two more spaces. The trace then claims later batches happened _inside_ the failed flush — exactly the nesting the indentation exists to show.
- The reaction-level state is already safe: `createReaction` wraps the user function in `try/finally` and calls `completeReaction` (`:177-184`), which restores `ident`, pops `reactionLogPosition` and decrements `inReaction`. `batchReactions` uses `try/finally` for `completeBatch` (`:192-199`). `flush` is the one tracer pair without it.
- `inReaction` is unaffected by the missing `flushEnd`, so log buffering (`flushLog` only when `inReaction === -1`) keeps working; the damage is indentation plus a missing `flush end` line.

Reproduced (red test, current output): after a throwing flush, the next batch logs `'  A - batch: ...'`, `'  A - flush!!!'`, `'    A - I: ...'`, `'  A - flush end'` instead of unindented lines, and the throwing flush has no `flush end`.

### Paired / nested flushes and the early return

- `Reactive.flush` (`reactive.ts:196-220`) returns immediately when `inFlush || disabled` (`:197`). The tracing override logs `flush!!!` **before** calling `super.flush()`, so a no-op flush still logs a `flush!!!` / `flush end` pair. That pair is balanced and harmless; it is noise, not drift, and is out of scope (TL;DR 4).
- Paired reactives are flushed from `Reactive.flush`'s `finally` (`reactive.ts:215-218`), after `inFlush = false`. Each is itself a `ReactiveWithTracking` and logs its own pair nested under the outer one (see the pairing test expecting `'  A - flush!!!'` … `'  A - flush end'` inside `B`'s flush). If an inner reaction throws, the inner override must restore its two spaces before the outer override restores its own; with `try/finally` at both levels the unwinding is LIFO and balanced. Without it, a throw in a paired reactive leaks four spaces.
- If the outer reaction throws and a paired flush in `Reactive.flush`'s `finally` throws too, JS keeps the later exception; the outer `finally` still runs `flushEnd`. Indentation stays balanced regardless of which error wins.

## Prior Art / Adjacent Mechanisms

- `ReactiveWithTracking.createReaction` and `batchReactions` (`reactive-with-tracing.ts:175-199`) — the exact try/finally pairing pattern, already in this file.
- Design Log #254 — same root cause class (state reset skipped on a throw) in `Reactive` itself, fixed by moving resets into `finally`.
- `runReaction` in `reactive.ts` (`popRunningReaction` in `finally`, `:186-193`) — same pattern.

## Null Hypothesis — is this worth changing?

Do nothing: tracing is a dev-only debug aid, and a throw already prints an error. Rejected because (a) the defect is not limited to the failing flush — it corrupts every later line for the rest of the session, so the tool misleads precisely when someone is debugging a failure; (b) the fix is a three-line `try/finally` matching the two neighbouring methods, no new API, type or option; (c) since #254 a throw is survivable, so post-throw tracing is a real scenario. No new primitive is needed — the existing `flushEnd` call just moves into `finally`.

## Q&A

- **Q: Log `flush end` or something like `flush threw`?** A: `flush end`. It keeps the format stable for readers and tests, mirrors `createReaction` (logs a normal completion line on throw), and the error is visible to the caller. A distinct marker would be a log-format change with no consumer asking for it.
- **Q: Should `flush!!!` stop being logged when `super.flush()` will early-return?** A: Not here. That would need the override to read `inFlush`/`disabled` (private in `Reactive`) or change `reactive.ts`; it is balanced noise, separate from this bug.
- **Q: Do the tests touch the global tracer?** A: No. Each builds its own `ReactiveTracer()` (no console flush) and passes it to every `ReactiveWithTracking` it creates, exactly as the pairing tests do (they name it `runOrder`); the global tracer created at module load is never passed to these instances, so it is never involved; importing the module does install `setMkReactive` globally, which the test file already does today.
- **Q: Any other consumer in this repo?** A: No runtime or devtools package imports `./tracing`; only the readme, commented-out example imports, and `test/reactive.test.ts`.

## Design

```ts
flush() {
    this.reactiveTracer.flush(this.name);
    try {
        super.flush();
    } finally {
        this.reactiveTracer.flushEnd(this.name);
    }
}
```

No other change. Exception propagation is unchanged (`finally` without `catch`). If `flushEnd` itself threw it would mask the reaction's error, but `flushEnd` only slices a string and pushes to an array (or `console.debug` via `flushLog` when `inReaction === -1`), so it does not throw in practice.

## Implementation Plan

1. **Reproduction test (done, red):** `packages/runtime/reactive/test/reactive.test.ts`, `describe('tracing stays balanced after a reaction throws (DL #262)')`, test `should log flush end and keep later trace lines unindented when a reaction throws in flush`. Setup: own tracer, one `ReactiveWithTracking('A')`, one signal, one reaction that reads it and throws on demand. Act: batch-set the signal with the throw enabled (expect `toThrow('reaction failed')`), then batch-set again with it disabled. Assert the full `tracer.log`: both flushes logged as `A - flush!!!` / `  A - I: (A1) -> () --> ()` / `A - flush end`, all at top-level indentation. Current failure:
   ```
   -   "A - flush end",
   -   "A - batch: -> (A1) --> (A - I)",
   -   "A - flush!!!",
   -   "  A - I: (A1) -> () --> ()",
   -   "A - flush end",
   +   "  A - batch: -> (A1) --> (A - I)",
   +   "  A - flush!!!",
   +   "    A - I: (A1) -> () --> ()",
   +   "  A - flush end",
   Tests  1 failed | 54 passed (55)
   ```
2. **Paired-throw test (required, done, red):** same describe, test `should log both flush ends and keep later trace lines unindented when a paired reaction throws`. Setup: own tracer (`runOrder`), `B` with signal `B1`, `A` with `A.enablePairing(B)` and one reaction that reads `b1()` and throws on demand. Act: `B.batchReactions(() => setB1(2))` with the throw enabled (expect `toThrow('paired reaction failed')`; `A.flush` throws from `B`'s `finally`, `reactive.ts:215-217`), then `setB1(3)` with it disabled. Assert the full `runOrder.log` (expected written from the design, not from output): both batches log `B - batch: -> (B1) --> (A - I)` / `B - flush!!!` / `  A - flush!!!` / `    A - I: (B1) -> () --> ()` / `  A - flush end` / `B - flush end`, the second batch at top-level indentation. Current failure:
   ```
   -   "  A - flush end",
   -   "B - flush end",
   -   "B - batch: -> (B1) --> (A - I)",
   -   "B - flush!!!",
   -   "  A - flush!!!",
   -   "    A - I: (B1) -> () --> ()",
   -   "  A - flush end",
   -   "B - flush end",
   +   "    B - batch: -> (B1) --> (A - I)",
   +   "    B - flush!!!",
   +   "      A - flush!!!",
   +   "        A - I: (B1) -> () --> ()",
   +   "      A - flush end",
   +   "    B - flush end",
   ```
3. **Fix:** the `try/finally` above in `reactive-with-tracing.ts:201-205`.
4. **Verify:** `cd packages/runtime/reactive && yarn test`; then `yarn confirm` at the repo root.
5. **Close out:** append Implementation Results here; set this log and its index row to `[Implemented]`.

## Trade-offs

- `flush end` on a throw looks identical to a successful flush; a reader distinguishes them by the thrown error and the failed reaction line. Accepted to keep the format stable.
- The no-op `flush!!!` / `flush end` pair on early return remains (noise, not a bug).

## Scope Pre-mortem

- _"It also needed a reactive.ts change"_ — no; the tracer state is fully owned by the override.
- _"Pairing tests broke"_ — they assert successful flushes, whose output is identical with `finally`.
- _"Someone extends it to log errors / change format"_ — out of scope; would need its own log.
- _"Mixed-up class name"_ — the code calls it `ReactiveWithTracking`; do not rename it in this change.

## Feedback Loop Decision (jay-feedback)

Neither. This is an internal fix in a dev-only tracing helper; there is no user-authored pattern an agent-kit guide should teach and no mistake a `jay-stack validate` rule could catch. The pattern ("pair tracer calls with try/finally") is local to one file and now uniformly applied there.

## Verification Criteria

- Both DL #262 tests are green with unchanged expectations: the single-reactive throw, and the paired throw (full trace balanced, `  A - flush end` and `B - flush end` both logged at the throw, later lines unindented).
- All other `packages/runtime/reactive` tests (including DL #254 and pairing tests) stay green.
- `yarn confirm` passes.
- `reactive-with-tracing.ts` diff is limited to the `flush` method.

## Implementation Results

2026-12-08. Implemented as designed, no deviations.

- `lib/reactive-with-tracing.ts`: `ReactiveWithTracking.flush` wraps `super.flush()` in `try`, with `reactiveTracer.flushEnd(this.name)` in `finally`. No `catch`, so the error reaches the caller unchanged. No public API change, no version bump.
- Tests (`describe('tracing stays balanced after a reaction throws (DL #262)')`): `should log flush end and keep later trace lines unindented when a reaction throws in flush` and `should log both flush ends and keep later trace lines unindented when a paired reaction throws` — both red before the fix, green after.
- Results: `packages/runtime/reactive` 56/56; `yarn confirm` passes.
- Follow-up left open: the commented-out example imports still use the old `'jay-reactive/tracing'` package name.
