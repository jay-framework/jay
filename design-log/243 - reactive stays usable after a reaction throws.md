# Design Log #243 — Reactive Stays Usable After a Reaction Throws

## Status

**[Design]** — 2026-12-06. Captures pre-existing defects found while designing Design Log #242. Problem statement and reproduction tests only; the proposed direction is **not yet reviewed**. No implementation.

## Decisions for the Implementer (TL;DR)

1. Scope: after a reaction throws inside `flush()`, a `Reactive` must keep batching, auto-batching and resolving `toBeClean()` exactly as before the throw. The exception itself still propagates to the caller (unchanged).
2. Flush semantics (single forward pass, Design Log #242) are not changed here. A throwing reaction's pending marks surviving to the next flush is current behaviour and stays.
3. Reproduction tests (red) are to live in `packages/runtime/reactive/test/reactive.test.ts`, `describe('reactive stays usable after a reaction throws (DL #243)')`; Design Log #242's Phase 1 moves them there.

## Problem

All citations are `packages/runtime/reactive/lib/reactive.ts` on branch `reactive_flush_ordering` (2026-12-06).

1. **`inBatchReactions` stuck after a throw in a batch.** `batchReactions` (`:136-147`) calls `flush()` in its `finally` (`:143`) and only then resets `inBatchReactions = false` (`:144`) and resolves `dirty` (`:145`). If a reaction throws inside that `flush()`, `:144-145` are skipped. Every later `batchReactions` hits `:137` (`if (this.inBatchReactions …) return func()`) and runs without flushing; `triggerReaction` (`:116-117`) no longer schedules the auto-batch because `inBatchReactions` is true. The instance never flushes again on its own.
   Test: `should flush later batches after a reaction throws inside a batch`.
2. **`isAutoBatchScheduled` stuck and `dirty` never resolved after a throw in a flush.** `flush()` resets `isAutoBatchScheduled` (`:184-188`) and resolves `dirty` (`:190`) only on normal completion of the `try`. A throw in the auto-batch flush (`:153-156`) leaves `isAutoBatchScheduled = true`, so `ScheduleAutoBatchRuns` (`:149-158`) never schedules again, and `toBeClean()` (`:160-162`) returns a promise that never resolves.
   Test: `should keep auto-batching and resolve dirty after a reaction throws in the auto-batch flush`.

Scope: `Reactive` in `@jay-framework/reactive`; every consumer (component, runtime, secure, …) inherits it. A single throwing user reaction (e.g. an effect or render error) silently freezes all later updates of that component.

## Proposed Direction (not yet reviewed)

- Move the state resets that must happen regardless of outcome into `finally` blocks: in `batchReactions`, reset `inBatchReactions` and resolve `dirty` even when `flush()` throws; in `flush`, clear the auto-batch schedule (`isAutoBatchScheduled`, `timeout`) and resolve `dirty` in `finally`.
- Open questions for the design round: whether `dirty` should resolve or reject after a throw; whether pending marks left by a throw should schedule a new auto-batch; interaction with paired reactives' `reactivesToFlush` (`:193-196`).

## Verification Criteria

- [ ] The two DL #243 tests turn green; all other reactive tests unchanged.
