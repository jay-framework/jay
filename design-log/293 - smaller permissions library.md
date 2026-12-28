# Design Log #293 — A smaller permissions library

**Status:** [Implemented] — approved by the owner, 2026-12-28, with our build minified. Refines DL#291 §10.

## Decisions for the Implementer (TL;DR)

1. **The browser library no longer parses.** `parsePolicy` and `PolicyParseError` leave `@jay-framework/editing-policy/permissions`, and `yaml` goes with them. Both stay in `./api`.
2. **The server parses, and sends the `PolicyFile` as JSON.** `permissionsAt` and `describeRole` already take a `PolicyFile`, so their signatures don't change.
3. **The smoke test's `policy.file` returns `{ policy }`** instead of `{ text }`.
4. **Our build is minified (owner),** by a small plugin in `vite.permissions.config.ts` that uses Vite's `transformWithEsbuild`. Vite's own `minify` would leave 16.5 KB, not 12.5 (Q3).
5. **The existing bundle test is the guard.** It lists the packages inside the bundle, so `yaml` can't come back unnoticed. `yaml` leaves that list.
6. **`minimatch` stays** (Q4).

## Background

DL#291 §10 added a library that tells an editor in the browser what a user may do. It is one file with `minimatch` and `yaml` inside. A consumer, the AIditor design session, asked to make it smaller.

## Problem

✅ Measured on main at f7cfa47e6, gzipped:

| Build                                            | Today | Without `yaml` |
| ------------------------------------------------ | ----- | -------------- |
| `dist/permissions.js`, loaded as it is           | 63 KB | 19.5 KB        |
| Minified by an app that bundles it               | 42 KB | **12.5 KB**    |
| The same, when the app uses only `permissionsAt` | 23 KB | 12 KB          |

`yaml` is three quarters of the minified code. Only `parsePolicy` uses it, and a browser has no need to parse: DL#291 §10 already says that the server supplies the published policy.

## Prior Art / Adjacent Mechanisms

| Mechanism                                 | Solves or constrains                                                                                                              |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Tree shaking in the consumer              | Not enough: a third of `yaml` remains even if only `permissionsAt` is used (✅ measured, 23 KB).                                  |
| `./api`                                   | Already exports `parsePolicy` for servers (✅ `lib/api.ts:4`), and a project can import it (✅ run from the smoke test).          |
| `PolicyFile`                              | Plain data: strings, numbers, booleans, arrays and objects (✅ `lib/policy/schema.ts`).                                           |
| `test/permissions-entry.test.ts` (DL#291) | Builds the library and compares the packages inside with a fixed list (✅ read), also those that come in through another package. |

**Null hypothesis:** leave it, since bundlers remove part of it. They leave 23 KB at best, half of it for a parser that nobody calls.

## Questions and Answers

**Q1. Does the policy survive JSON?**
**A.** Yes. ✅ Run: all 296 policy files that parse (the package's fixtures and the smoke test's), 7353 queries. `permissionsAt` and `describeRole` gave the same answers and the same errors before and after JSON. Optional fields that aren't set disappear, which the library treats the same.

**Q2. What happens to the errors?**
**A.** `PolicyParseError` can only come from `parsePolicy`, so it goes to the server with it. The server reports a policy that doesn't parse. `PolicyToolError` stays in the browser library: `permissionsAt` and `describeRole` throw it for an unknown role.

**Q3. Turn on `minify` for our build?**
**A. (owner)** Yes. The proposal was to leave it to the app that bundles the library, which gets 12.5 KB either way. Minified, the file is as small for a page that loads it directly.
Vite's `minify` isn't enough: in a library's ES build it keeps the whitespace (✅ `isEsLibBuild` in Vite 6.4.4), which gives 16.5 KB (✅ run). It does so to keep the `/* @__PURE__ */` comments that help an app to drop unused code. So a plugin minifies the finished file with `transformWithEsbuild`, which Vite exports: no new dependency.

**Q4. Replace `minimatch` too?**
**A. (owner)** No. It would give about 4 KB (✅ 3.5 KB without it, before adding a matcher). But `compare` must then use the same new matcher, or the editor and the publish check could disagree. That changes how policy authors' selectors match. The consumer doesn't ask for it.

**Q5. Should `policy.file` return the text as well?**
**A. (owner)** No. Nothing would read it. The markdown part is in `policy.body`.

**Q6. The parsed policy now travels between server and browser. Can the two disagree?**
**A.** Only if they run different versions of the package. So the guide says to use one version for both, and not to store the JSON: the source is the policy file.

## Design

```ts
// server
import { parsePolicy } from '@jay-framework/editing-policy/api';
const policy = parsePolicy(publishedPolicyText); // send it as JSON

// browser
import { permissionsAt, describeRole } from '@jay-framework/editing-policy/permissions';
import type { PolicyFile } from '@jay-framework/editing-policy/permissions';
const { edits } = permissionsAt(policy, roles, file, node.policy);
```

```mermaid
flowchart LR
  F[jay-policy.md] --> S["server: parsePolicy"]
  S -->|JSON| B["browser: permissionsAt"]
  S --> C[compare]
```

- ✅ `lib/permissions-entry.ts` exports: `permissionsAt`, `describeRole`, `ROLE_DESCRIPTION_MAX`, `PolicyToolError` and the types.
- ❌ Import `./api` in a browser. It brings in `fs` and the compiler (DL#291 §10).

**Files:** `lib/permissions-entry.ts`; `test/permissions-entry.test.ts`; `agent-kit/devops/editing-policy.md`; in the smoke test `src/plugins/policy-inspector/tools.js`, `public/what-is-this.html` and `test/smoke.test.ts`. The plugin goes in `vite.permissions.config.ts`.

This breaks callers that import `parsePolicy` from `./permissions`. The policy has no users except the examples (DL#291), so there is no transition.

## Verification Criteria

1. The packages inside the bundle are `minimatch`, `brace-expansion`, `balanced-match` and our own code.
2. For every query fixture, the browser library gives the same result with the JSON of the policy as `./api` does with the policy itself.
3. The smoke test's `what-is-this.html` still lists the roles and shows permissions and tints.
4. The built file is at most 14 KB gzipped, checked by the bundle test. An app that uses only `permissionsAt` pays no more than that.

## Scope Pre-mortem

- **Debugging a minified file:** no source map is shipped. The source is in the repo; add a map when someone needs it.
- **`yaml` in the server build:** unchanged.
- **Checking the JSON in the browser:** not done. It comes from the same server that supplies the roles, and the result is only advice for the UI; `compare` decides.

## Implementation Plan

1. Tests: drop `yaml` from the package list, parse with `./api`, pass the policy through JSON. Then the entry.
2. Smoke test: the action, the page and its tests.
3. Guide, and tell the AIditor session about `{ policy }`.

## Trade-offs

- The shipped file isn't readable.
- An editor needs a server that parses. It has one anyway, since the browser can't be trusted with the choice of policy and roles.
- The shape of `PolicyFile` becomes something that server and browser share (Q6).

## Implementation Results

All three steps are done.

- **Size:** `dist/permissions.js` is 34.8 KB, 12.5 KB gzipped (was 272 KB and 63 KB). Bundled by an app with esbuild: 12.5 KB, or 12.0 KB with only `permissionsAt`.
- **Tests:** `editing-policy` 922/922; smoke test 175/175, with `what-is-this.html` in a browser.
- **Deviation:** the plugin minifies in `generateBundle`, not in `renderChunk`. After `renderChunk`, Vite's own esbuild step prints the whitespace again, which gave 14.4 KB. The size check found it.

**Claims falsified:** DL#291 §10, "`minimatch` and `yaml` inside" and its sizes, no longer hold (by design; a pointer is added there).
