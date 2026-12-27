# CLAUDE.md

IMPORTANT - YOU ARE NOT ALLOWED TO USE toContain ON CODE FILES.

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What is Jay

Jay is an experimental framework solving the design-to-code problem. It establishes a contract between design tools and headless components, enabling designers to build UI in their tools while developers write headless logic. The contract (`.jay-contract` YAML files) is the source of truth for both sides.

## Build & Development Commands

```bash
yarn install              # Install dependencies (Yarn 4.12.0, Node >= 20)
yarn build                # Build all packages (uses wsrun)
yarn build:watch          # Watch mode for all packages
yarn build:check-types    # TypeScript type checking only
yarn test                 # Run all tests (Vitest via wsrun)
yarn confirm              # Full validation: rebuild + type check + test + format
yarn confirm:changed      # Same, for packages changed since origin/main (see Fast test loop)
yarn format               # Prettier + fix imports + trailing newlines
yarn clean                # Remove dist directories
yarn reinstall            # Full clean + yarn install + rebuild
```

Run commands from a specific package directory for scoped work. Prefix with `yarn run` if dependency resolution errors occur.

To run a single test file:

```bash
cd packages/<group>/<package>
yarn vitest run test/<test-file>.test.ts
```

### Fast test loop

Don't run the root `yarn build` (~3 min) or `yarn confirm` while iterating. A test imports its own package from `lib/`, but other `@jay-framework/*` packages from their built `dist/`, so an upstream edit is invisible until that package is rebuilt. Two ways around that:

- **Source mode (preferred):** `JAY_TEST_FROM_SOURCE=1 yarn vitest run …` resolves runtime, compiler and jay-stack packages to `lib/` sources, including the browser and SSR code dev-server's inner Vite serves. No build needed. Plugins (`packages/plugins/*`) and bins run as child processes (`jay-cli`, `jay-stack-cli`) still load `dist/`.
- **Rebuild only what you edited:** `cd packages/<group>/<package> && yarn build:js` (~1s, skips types). Packages import their `@jay-framework/*` dependencies from `dist/` rather than bundling them, so the edited package is the only one to rebuild.

Which suite to run (standalone wall-clock times):

| Change in                                                                                       | Run                                                                                                                                                          | Time |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- |
| runtime, component, compiler, compiler-jay-html, rollup-plugin, stack-server-runtime, stack-cli | that package's `yarn vitest run`                                                                                                                             | 1–7s |
| anything that affects SSR or hydration output                                                   | one hydration fixture: `cd packages/jay-stack/dev-server && JAY_TEST_FROM_SOURCE=1 yarn vitest run test/hydration-page.test.ts -t '4a. Phase-aware forEach'` | ~4s  |
| dev-server                                                                                      | the relevant test file; the whole suite is ~40s                                                                                                              |      |

Hydration fixtures are split by theme across `test/hydration-{page,headless,headfull,async}.test.ts` (shared harness in `hydration-harness.ts`). Regenerate compiler fixture snapshots with `UPDATE_FIXTURES=1`.

Before reporting done, run `yarn confirm:changed` (~2 min): metadata check, then build, type check and test of the packages changed since `origin/main`, then prettier on the changed files. It does not test dependents of what you changed. When you change something many packages rely on, run their suites too, or run the full `yarn confirm`.

CI (`.github/workflows/ci.yml`, DL#288) runs the full check on every pull request in about 8 minutes: formatting and metadata, build, type check, and the unit, dev-server and example tests in parallel. Rely on it for the full suite: push, then wait with `gh pr checks <pr> --watch` (in the background), instead of running `yarn confirm` locally. To reproduce a failing group locally, run the command its job shows (e.g. `yarn workspace @jay-framework/dev-server test`).

### Running and stopping a dev server

Start an example's dev server with `--test-mode` so it can be stopped cleanly. It picks a free port, so several worktrees can run at once. Read the URL from the `Dev Server: http://localhost:<port>` line. Stop it through its shutdown endpoint, not with `pkill -f`, which also kills dev servers in other worktrees. Details: `packages/jay-stack/stack-cli/agent-kit-template/designer/cli-commands.md` (Test mode endpoints).

```bash
yarn dev --test-mode            # or --timeout <seconds> to stop on its own
curl -s http://localhost:<port>/_jay/health
curl -X POST http://localhost:<port>/_jay/shutdown
```

### Smoke-test pages

A new page in `examples/jay-stack/smoke-test/src/pages/` must be linked from the index page (`src/pages/page.jay-html`) and visited in `test/smoke.test.ts`. `yarn test:pages` in that example checks both in under a second.

## Monorepo Structure

Yarn workspaces with `wsrun` for cross-package commands. All publishable packages are scoped `@jay-framework/`.

### Package Groups

- **`packages/runtime/`** — Client-side libraries

  - `reactive` — Signal/memo/effect reactivity core
  - `component` — Component construction (`makeJayComponent`), hooks (`createSignal`, `createMemo`, `createEffect`, `createEvent`, `provideContext`)
  - `runtime` — DOM manipulation (compiler output target)
  - `secure` — Sandbox isolation for 3rd-party components
  - `json-patch` — RFC 6902 JSON Patch with immutable support
  - `list-compare` — List diffing algorithm
  - `jay-4-react` — React integration
  - `contract-types`, `serialization`, `view-state-merge`, `runtime-automation`

- **`packages/compiler/`** — Build-time tools

  - `compiler` — Core compiler library
  - `compiler-jay-html` — `.jay-html` parsing and code generation
  - `compiler-jay-stack` — Full-stack compilation
  - `compiler-analyze-exported-types` — Type extraction from source
  - `compiler-shared` — Shared utilities (includes `prettifyHtml`)
  - `compiler-shared-typescript` — Shared TypeScript analysis: parsing, name binding resolver, component code and helpers for validators
  - `vite-plugin`, `rollup-plugin` — Bundler integrations
  - `cli` — Command-line tools
  - `typescript-bridge` — TS interop

- **`packages/jay-stack/`** — Full-stack framework

  - `full-stack-component` — `makeJayStackComponent` with three-phase rendering
  - `stack-client-runtime`, `stack-server-runtime` — Client/server runtimes
  - `dev-server` — Development server
  - `editor-server`, `editor-client`, `editor-protocol` — Design tool integration
  - `stack-cli`, `route-scanner`, `plugin-validator`, `logger`

- **`packages/plugins/`** — Plugin implementations (`gemini-agent`, `webmcp`)

## Key Architectural Concepts

### Three-Phase Rendering (Jay Stack)

Components render in three phases, each for different data availability:

1. **Slow** — Build time (SSG), static content
2. **Fast** — Request time (SSR), per-request data
3. **Interactive** — Client-side, reactive updates

### Contract → ViewState + Refs

A `.jay-contract` (YAML) compiles to TypeScript types:

- **ViewState**: Data and variant states the component provides to the view
- **Refs**: Named HTML elements/sub-components the component can interact with

### DOM Access — Prefer Refs

Jay Stack owns the DOM lifecycle. In `page.ts`, plugins, and headfull components:

- **Declare UI in jay-html** with `ref="..."`; drive visibility, lists, and layout with ViewState (`if`, `forEach`, bindings) — not `document.createElement` or `document.body.appendChild`.
- **Reach elements through refs** — `refs.myElement.onclick`, `oninput`, or `refs.myElement.exec$((el) => …)` for focus, scroll, and measure. Do not use `document.querySelector` / `getElementById` for elements the template already renders.
- **Drags and pointer tracking** — use `setPointerCapture` on the ref element that started the interaction; avoid `document.addEventListener('mousemove'|'mouseup')`.
- **`document` is a last resort** — offscreen nodes (e.g. export `canvas`), `elementFromPoint` for coordinate hit-testing, or tests. Add a one-line comment explaining why.

Cursor rule: `.cursor/rules/jay-dom-refs.mdc`. Skill: `.cursor/skills/jay-dom-refs/SKILL.md`. Agent kit: `packages/jay-stack/stack-cli/agent-kit-template/developer/component-refs.md`.

### Reactive Is Forward-Only

`packages/runtime/reactive` is forward-only by design: reactions run in creation order, at most once per flush. A reaction that writes a value read by an earlier reaction (or by itself) does not re-trigger it — the write is dropped for that flush and warned (`[jay reactive] reaction #i was re-triggered by reaction #j`). Never add a backward flush or re-run earlier reactions: a reaction that updates the value it reacts to would trigger itself again, creating a cycle. Changes to the update order need a design log and maintainer approval.

Details: `packages/runtime/reactive/readme.md` (Reaction ordering). App-developer side: `packages/jay-stack/stack-cli/agent-kit-template/developer/component-state.md`.

### Component Types

- **Headfull** (jay-html + component): Has both UI and logic
- **Headless** (contract + component): Logic only, UI provided separately
- Both can be client-only (`makeJayComponent`) or full-stack (`makeJayStackComponent`)

### Plugin System

Plugins provide headless components via `plugin.yaml` declaring contracts and actions. `agent-kit` generates discovery indexes.

## Package Layout Convention

Each package follows:

```
lib/          # Source TypeScript
test/         # Tests (mirrors lib/ structure)
test/fixtures/  # External fixture files
dist/         # Build output
```

## Testing Standards

- **Fixture-based**: Store inputs/expected outputs in `test/fixtures/<feature>/` as separate files, not inline
- **Contracts in YAML**: Parse with `parseContract()`, validate with `checkValidationErrors()`
- **Full comparisons**: Use `toEqual` with `prettifyHtml()` for HTML output, not `toContain`
- **Helper functions over beforeEach**: Return elements directly from helpers instead of using side-effect setup
- **One test file per module**: `<module-name>.test.ts`

## Design Log Methodology

The project follows a rigorous design log methodology for all significant features and architectural changes. **The design log is the source of truth.** Any plan — whether provided by the user, generated during plan mode, or inferred — must be validated against the design log before implementation. If a plan deviates from the design log, flag the deviation and follow the design log. Do not accept or implement plans that contradict the design log without explicit user approval to change the design.

### Before Making Changes

1. **Check design logs first** — Before searching the codebase or guessing at how things work, read `./design-log/index.md`, then the related design logs. They explain the architecture, patterns, rationale, and constraints. Use them as your starting point for understanding any feature area, not blind code searching.
2. **For new features**: Create design log first, get approval, then implement
3. **Prioritize prevention over features** — For any new task, bug, or feature, evaluate solutions in this order:
   - **Validation first** (`jay-stack validate` via stack-cli) — Can the problem be caught at build/validation time? Add a validation rule that detects and reports the issue with a clear error message. Most bugs become non-issues if they're caught early.
   - **Agent-kit guide second** — Can the problem be prevented by better documentation? Update or create an agent-kit guide so AI agents (and humans) avoid the pattern that causes the issue.
   - **Framework feature last** — Only add framework code (compiler, runtime, new syntax) when validation and documentation cannot solve the problem. Framework features have the highest maintenance cost.
4. **Name the shared cause before the second workaround** — if a change works around the same obstacle as a recent related DL, say so in Prior Art; two workarounds for one obstacle means redesign the obstacle (DL#195).
5. **Serial-supersession tripwire** — if a DL supersedes or reverses (Creating #17) part of its own predecessor twice in a short span, stop and write a root-cause retrospective DL before the next increment (DL#195).
6. **Do not preserve backward compatibility** unless explicitly requested. This is an experimental framework — prefer clean APIs over backward-compatible shims.

### When Creating Design Logs

1. **Structure**: Decisions for the Implementer (TL;DR) → Background → Problem → Prior Art / Adjacent Mechanisms → Questions and Answers → Design → Verification Criteria → Scope Pre-mortem → Implementation Plan → Examples → Trade-offs
2. **Lead with a "Decisions for the Implementer" TL;DR**: at the very top, list the settled decisions and the non-obvious constraints (the things a dev would otherwise reconstruct by reading the whole Q&A thread). Thoroughness lives below; navigability lives on top.
3. **Prior Art / Adjacent Mechanisms section**: before designing, enumerate the existing framework mechanisms in the same area (coordinate system, ConstructContext, existing runtime primitives, related DLs) and state whether each solves or constrains the problem. This is the author's job up front — do not rely on review to surface what already exists.
4. **Minimize new surface (null hypothesis first)**: for every proposed new mechanism (API, type, syntax, runtime facility), first state why an _existing_ primitive does not already suffice. Prefer subtraction. The simpler model is often also the more correct one — reach for new surface only after the null hypothesis fails.
5. **Trace it through the real runtime code**: for any design touching the runtime data/update path, walk one concrete change through the actual functions with file:line citations _before_ declaring the design sound. Do not reason about runtime behavior abstractly — update gates, reference checks, and lifecycle order are where designs break. Tag each step's claims per #16.
6. **Be specific**: Include file paths, type signatures, validation rules
7. **Show examples**: Use checkmark/cross for good/bad patterns, include realistic code
8. **Explain why**: Don't just describe what, explain rationale and trade-offs
9. **Ask Questions (in the file)**: For anything that is not clear, or missing information
10. **When answering question**: keep the questions, just add answers
11. **Be brief**: write short explanations and only what most relevant
12. **Draw Diagrams**: Use mermaid inline diagrams when it makes sense
13. **Define verification criteria**: how do we know the implementation solves the original problem
14. **Scope pre-mortem**: before the Implementation Plan, list what this will _not_ handle and decide each gap (defer / own DL). A multi-subsystem design is a program — decompose it; a long tail of follow-ups patching foreseeable gaps means the surface was under-specified (DL#196 → #198/#200–#205).
15. **Boundary / multi-target changes need fixtures + a live example up front**: crossings (component boundary, or element/hydrate/server/sandbox targets) render wrong _silently_ — invisible to types and validation — so plan cross-target fixtures and a running example from the start, not a late phase (DL#195).
16. **Tag claims**: mark every checkable claim, above all the load-bearing ones (a file:line, "no new runtime", "primitive X suffices", a CSS/DOM behavior), ✅ verified (with the file:line read / command / test run), ⚠️ assumed, or ♻️ inherited (cite source DL §). Inherited claims count as assumed until re-verified in current code. Code and proto comments are claims, not evidence. Unverified claims are what review attacks first (DL#196).
17. **Reversals**: when a DL reverses a decision of an earlier DL, append `↩️ Reversed by DL#N: <reason>` to the original DL and its index line. (A reversal overturns one decision; `[Superseded by #N]` means the whole DL was replaced.) For high-stakes decisions, rejected alternatives may state "Revisit if: <observation>".

### When Implementing

1. **Follow the implementation plan** phases from the design log
2. **Never rewrite the initial design sections** once implementation started — append-only from here.
3. **Resolve assumptions first**: before each phase, verify its ⚠️/♻️ claims against the code or by running them.
4. **Then write tests** or update existing tests to match new behavior, before the implementation.
5. **Implementation Results**: append results, findings, bugs, and deviations (with why the implementation differs from the design) as you go; after implementation, end with a summary of deviations.
6. **Run tests**: Include test results (X/Y passing) in Implementation Results
7. **Claims falsified**: list in Implementation Results every claim (this DL or earlier) found wrong, and how. Write "none" if none.
8. **Corrections travel**: on finding a wrong claim in any DL: append a ⚠️ Correction block (never edit in place), add a ⚠️ pointer in every DL that depends on it (grep design-log/), append `⚠️ Corrected by DL#N` to its index line, and fix code/comments repeating it.
9. **A new mini-design gets its own DL**: don't embed speculative design (own options/status) in an Implementation Results appendix — split and link it (DL#196).

### When Answering Questions

1. **Reference design logs** by number when relevant (e.g., "See DL#50")
2. **Use codebase terminology**: ViewState, Contract, JayContract, phase annotations
3. **Show type signatures**: This is a TypeScript project with heavy type usage

### On User Feedback

1. **Assess feedback type**: Clarification → answer directly; Bug → fix or design log; Feature → evaluate design log need; Implementation issue → append to existing log
2. **Append to existing design log** if: relates to in-progress work, missed constraint, implementation deviation, or refines existing design
3. **Create new design log** if: new feature, multi-component change, architectural challenge, or affects multiple design logs
4. **Ask clarifying questions** when: goal unclear, scope ambiguous, trade-offs exist, or missing context
5. **Proceed directly** when: feedback specific and actionable, solution straightforward, no significant trade-offs
6. **When uncertain**: State assumptions, propose options (quick fix vs. proper solution), ask for preference

### Design Log Index

1. **Maintain `./design-log/index.md`**: Catalog important design logs by category in markdown tables
2. **After creating/updating**: Add new entries to appropriate category table
3. **One line per entry, led by a status tag**: **[Design]** / **[Implemented]** / **[Parked]** / **[Rejected]** / **[Retrospective]** / **[Promoted]** / **[Superseded by #N]**. A partially implemented DL may qualify the tag with its phases (**[Implemented: A1–A3]**). After the tag, append any `↩️ Reversed by DL#N` (Creating #17) or `⚠️ Corrected by DL#N` (Implementing #8) markers. Keep descriptions to one short line — detail lives in the DL.
4. **Cross-cutting logs** (spanning more than this repo — Wix services, AIditor, dev machines) are kept in a separate internal repository; this repo's `index.md` has no entries for them, only a pointer to that repository.

## Creating Jay Artifacts

When creating jay artifacts (pages, components, contracts, plugins, templates), read the relevant role guides under `packages/jay-stack/stack-cli/agent-kit-template/` before writing code:

- **Jay Designer** — `agent-kit-template/designer/INSTRUCTIONS.md` — Creates `.jay-html` pages, binds to contracts and plugins, template syntax, styling
- **Jay Developer** — `agent-kit-template/developer/INSTRUCTIONS.md` — Creates `page.ts` components, page contracts, project config, services, state management
- **Jay Plugin Developer** — `agent-kit-template/plugin/INSTRUCTIONS.md` — Creates headless components, `plugin.yaml`, contracts, actions, services, plugin routes

Each role directory contains detailed guides on specific topics (routing, contracts, refs, render results, etc.). Read the `INSTRUCTIONS.md` first to understand the role's scope, then consult topic-specific guides as needed.

### CODING STANDARD

IMPORTANT - Do not use `require()` in ESM modules. Use static `import` at the top of the file. The codebase is ESM (`"type": "module"`) — `require` is not defined and will fail at runtime.
IMPORTANT - YOU ARE NOT ALLOWED TO USE toContain ON CODE FILES.
