# 288 - CI workflow

## Decisions for the Implementer (TL;DR)

- `.github/workflows/ci.yml` runs on every pull request and on push to `main`: the stages of `yarn confirm` in check mode.
- **Checks** (parallel with the build): `check:package-metadata`, `check:externals`, `prettier --check .`, no private registry URLs in `yarn.lock`.
- **Build** once, fail if it changed a tracked file, then upload every ignored file it wrote (`dist/`, `build/`, generated definitions — not `node_modules`) as an artifact.
- **Verify** in parallel on that output: type check, unit tests (all `@jay-framework/*` + `create-jay` except dev-server), dev-server tests, example tests. Each fails if it changed or left files.
- Node 22, as `publish.yml`. A new push to a PR cancels its running CI.

## Background

DL#286 left tests out of CI: `yarn confirm` on a developer machine was the only gate. DL#286 and DL#287 made the build leave the tree clean and fixed the load-sensitive dev-server tests, the two blockers for an automated gate.

## Problem

One sequential job (install → build → type check → `yarn test`) took over 11 minutes on a 4-core runner and failed: the first page visit in `hydration-headfull` exceeded vitest's 5s test timeout (dev-server suite 130s there, ~40s locally).

## Design

- Build once, test in parallel: the critical path is install + build + the slowest group, not their sum.
- dev-server `testTimeout: 15000` — a page's first visit compiles it; the browser tests that already set 15s passed.
- The yarn install is cached (`setup-node` `cache: yarn`); each verify job still installs, since `node_modules` links do not survive an artifact. Chromium is installed only for the browser groups (~20s).
- `fail-fast: false`, so one failing group still reports the others.

## Verification Criteria

The workflow passes on its own PR, with every job's tree check green.

## Scope Pre-mortem

- No Node or OS matrix — little to catch yet, doubles the cost.
- No `npm pack` check of published package contents (contracts/actions copied into plugin `dist/`) — own DL if needed.
- No coverage or required-check settings — branch protection is a repo setting, not this change.

## Implementation Results

Run 52101087732, all green, 8 minutes push to result:

| Job        | Time                        |
| ---------- | --------------------------- |
| Checks     | 2m00s (parallel with build) |
| Build      | 5m07s                       |
| Unit tests | 2m47s                       |
| Dev server | 2m40s                       |
| Type check | 2m06s                       |
| Examples   | 1m42s                       |

The first, sequential run: failed after 11m25s on the 5s timeout. Claims falsified: none.
