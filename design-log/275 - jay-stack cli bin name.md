# 275 - jay-stack CLI bin name

**Status:** [Implemented]

## Decisions for the Implementer (TL;DR)

1. **Ship both commands.** `packages/jay-stack/stack-cli/package.json` `bin` becomes `{ "jay-stack": "dist/index.js", "jay-stack-cli": "dist/index.js" }`.
2. **Canonical name is `jay-stack`.** `jay-stack-cli` is a permanent, supported alias.
3. **Scope rule:**
   - Text that people and agents read (docs, skills, guidance templates) and CLI output → normalize to `jay-stack`.
   - Executable invocations (package.json scripts, scaffolder spawns, tests) and generated example copies → unchanged, covered by the alias, listed under Deferred.
4. **Exact alias sentence** (in `developer/cli-commands.md` and `stack-cli/README.md`):

   > The command is also installed as `jay-stack-cli` (an alias); both names work.

   The invocation regex does not match it, because no subcommand follows the name.

5. **CLI output:**
   - New side-effect-free `lib/cli-name.ts` exports `CLI_NAME = 'jay-stack'` and `KNOWN_SUBCOMMANDS` (all 13).
   - `cli.ts:24` uses `.name(CLI_NAME)`.
   - `run-setup.ts:186,191` hints build their text from `CLI_NAME`.
6. **Test `stack-cli/test/cli-bin-name.test.ts`** checks:
   - (a) bin keys
   - (b) the de-duplicated invocation tokens in stack-cli README + `agent-kit-template/**` `toEqual(['jay-stack'])`
   - (c) `KNOWN_SUBCOMMANDS` equals the `.command('X` names extracted from the `cli.ts` text
   - (d) no `jay-stack-cli <subcommand>` invocation in `stack-cli/lib/**`
   - (e) the pure `findCliInvocations` on a negative fixture
7. **`files`: `readme.md` → `README.md`** (Phase 2, unconditionally). This has no packaging effect, because npm always includes the README whatever `files` says. It only makes the list match the real file name.
8. Do not change the build `name: '@jay-framework/jay-stack-cli'` in `vite.config.ts:12`; it is the package name, not the command.
9. CHANGELOG under `## Unreleased`; never bump versions; no `toContain`.

## Background

`@jay-framework/jay-stack-cli` is the Jay Stack CLI. Its `agent-kit-template/` is copied into user projects as agent guides; `create-jay` also ships a skill and a `CLAUDE.md` template. Whatever command name these show is what AI agents type.

## Problem

- ✅ `stack-cli/package.json:19` has `"bin": "dist/index.js"`, so npm names the command `jay-stack-cli` (the unscoped package name). No `jay-stack` executable exists.
- ✅ `stack-cli/lib/cli.ts:24` has `.name('jay-stack')`, so `--help` prints `Usage: jay-stack ...`.
- ✅ The stack-cli README (20 lines) and 44 agent-kit-template files use `jay-stack <cmd>`. Other docs (below) use `jay-stack-cli`, so the docs are inconsistent.
- ⚠️ The coordinator measured 2–4 wasted tool calls per task. Not re-measured here.

## Prior Art / Adjacent Mechanisms

- ✅ The other bins are string form: `compiler/cli/package.json:18` installs `jay-cli`, `create-jay/package.json:19` installs `create-jay`, `plugins/editing-policy/package.json:20` installs `editing-policy`. There is no `jay-stack` collision.
- ✅ The full consumer inventory below comes from a repo-wide `git grep -n jay-stack-cli`, excluding CHANGELOGs, design-log, `yarn.lock` and `@jay-framework/jay-stack-cli` package-name mentions. The non-invocation hits are listed at the end of this section.
- ⚠️ **Claim falsified (round 1 of this DL):** an earlier draft said "no skill files mention the CLI". In fact `create-jay/skills/jay/SKILL.md:68,74,94` use `jay-stack-cli`. It is now in scope.
- ✅ `lib/index.ts:17` has `import './cli'`, and `cli.ts` ends with the final `program.parse(process.argv)`. Importing either one parses argv, so the constants live in `cli-name.ts`.
- ✅ The 13 commands in `cli.ts` are: dev, build, serve, rebuild, cleanup, validate, sync, validate-plugin, setup, agent-kit, action, run, params (`grep -o ".command('[a-z-]*"`).
- ✅ Doc-scan test precedent: `stack-cli/test/check-internal-links.test.ts`, `agent-kit-dev-only-pages.test.ts`.
- ✅ npm creates one `.bin` link per key of an object `bin`. Verified in VC-6 QA on macOS: the packed tarball installed in a scratch project produced `node_modules/.bin/jay-stack` and `node_modules/.bin/jay-stack-cli`, both linking to `dist/index.js` (Windows not checked).
- Non-invocation hits, unchanged:
  - `compiler-shared/lib/source-masking.ts:3` (a comment naming the package)
  - `scripts/sync-to-golf.cjs:72` and `scripts/sync-to-wix.cjs:70` (package-to-folder maps)
  - `stack-cli/vite.config.ts:12`

### In scope (people- and agent-readable text, plus CLI output)

| File                                                                       | Lines                                                       |
| -------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `stack-cli/agent-kit-template/developer/cli-commands.md`                   | 3–31 (+ alias sentence)                                     |
| `stack-cli/agent-kit-template/developer/configuration.md`                  | 77–81                                                       |
| `stack-cli/agent-kit-template/developer/project-structure.md`              | 205–206                                                     |
| `stack-cli/agent-kit-template/designer/cli-commands.md`                    | 3–23                                                        |
| `stack-cli/agent-kit-template/designer/project-structure.md`               | 194–195                                                     |
| `stack-cli/agent-kit-template/devops/INSTRUCTIONS.md`                      | 23–102 (line 59 mixes both)                                 |
| `stack-cli/agent-kit-template/plugin/setup-guide.md`                       | 104, 139–141                                                |
| `stack-cli/agent-kit-template/plugin/plugin-structure.md`                  | 371                                                         |
| `stack-cli/README.md`                                                      | alias sentence (already says `jay-stack`)                   |
| `stack-cli/lib/run-setup.ts`                                               | 186, 191 (use `CLI_NAME`)                                   |
| `create-jay/skills/jay/SKILL.md`                                           | 68, 74, 94                                                  |
| `create-jay/templates/CLAUDE.md`                                           | 13                                                          |
| `create-jay/test/fixtures/agent-guidance-npm.md`, `agent-guidance-yarn.md` | 13 (expected output mirroring the template; update with it) |
| root `readme.md`                                                           | 155–156                                                     |
| root `jay-skill.md`                                                        | 15–91 (12 hits)                                             |
| `docs/core/building-jay-packages.md`                                       | 296, 337, 860                                               |

### Deferred (executable, works via the alias)

- `create-jay/lib/index.ts:88,101-102,108` (spawns) and `create-jay/lib/scaffold.ts:55-66` (generated scripts).
- Plugin `validate` scripts in `package.json`: a11y-validator, agent-skills, data-files, design-system-validator, editing-policy, markdown, seo-validator (`:30`), share.
- design-system-validator: `lib/validators/design-font-fallbacks.ts:216` message, its test (`test/validators/design-font-fallbacks.test.ts`, 5 hits) and its `agent-kit/designer/font-fallback-patterns.md:14`. The message and guide are agent-readable, but they belong to a separate plugin with fixture tests, so a later DL handles them together.
- `examples/jay-stack/{design-system-demo,fake-shop,smoke-test}/package.json` scripts and `test/smoke.test.ts`.
- ~~`examples/jay-stack/*/agent-kit/**`~~: moved in scope at implementation (scope change approved by product). See Implementation Results.
- `examples/jay-stack/fake-shop/package.json:12-13` (`jay-stack-cli contracts`, `contracts --list`): `contracts` is not a command today under either name. Follow-up, not this DL.

## Q&A

- **Null hypothesis: fix only the docs, to `jay-stack-cli`?** Rejected. `--help` and the docs majority say `jay-stack`; one bin key fixes them all.
- **Null hypothesis: rename the bin to `jay-stack` only?** Rejected. It breaks every generated project, plugin script and example.
- **The repo rule "do not preserve backward compatibility" vs. the alias?** The alias was explicitly requested. It is not a shim: `jay-stack-cli` is what every generated project runs today. Revisit if product asks for a single name; that would be a whole migration of the Deferred list in its own DL.
- **Why a repo test, not a `jay-stack validate` rule?** The drift is in this package's own docs and code. `yarn test` catches it deterministically.

## Design

### Code

- `lib/cli-name.ts`:
  ```ts
  export const CLI_NAME = 'jay-stack';
  export const KNOWN_SUBCOMMANDS = [
    'dev',
    'build',
    'serve',
    'rebuild',
    'cleanup',
    'validate',
    'sync',
    'validate-plugin',
    'setup',
    'agent-kit',
    'action',
    'run',
    'params',
  ];
  ```
  No imports, no side effects.
- `cli.ts:24` becomes `.name(CLI_NAME)`. `run-setup.ts:186,191` hints become `` `${CLI_NAME} setup ...` ``.
- `lib/find-cli-invocations.ts`:
  - `export function findCliInvocations(text: string): string[]` returns the matched command tokens in order.
  - Regex: `new RegExp(`(?<![\\w/@-])(jay-stack[\\w-]*)\\s+(${KNOWN_SUBCOMMANDS.join('|')})\\b`, 'g')`.
  - The lookbehind excludes `@jay-framework/jay-stack-cli`, paths and `compiler-jay-stack`.
  - The subcommand requirement excludes prose ("the jay-stack framework") and the alias sentence.

### Test `stack-cli/test/cli-bin-name.test.ts`

- **(e) Negative fixture** `test/fixtures/cli-bin-name/negative.md`, one case per line, hand-checked. The expected output is written first:

  | Line                                 | Matched? | Token             |
  | ------------------------------------ | -------- | ----------------- |
  | `npx jay-stack-tool validate`        | yes      | `jay-stack-tool`  |
  | `jay-stackx dev`                     | yes      | `jay-stackx`      |
  | `jay-stack-cli setup`                | yes      | `jay-stack-cli`   |
  | `npx jay-stack dev`                  | yes      | `jay-stack`       |
  | `jay-stak dev`                       | no       | (prefix mismatch) |
  | `@jay-framework/jay-stack-cli setup` | no       | (lookbehind `/`)  |
  | `compiler-jay-stack build`           | no       | (lookbehind `-`)  |
  | `the jay-stack framework`            | no       | (no subcommand)   |
  | the alias sentence                   | no       |                   |

  Expected `toEqual(['jay-stack-tool','jay-stackx','jay-stack-cli','jay-stack'])`.

- **(b) Docs:** tokens from stack-cli `README.md` (which includes `npx jay-stack dev`) and `agent-kit-template/**/*.md`, de-duplicated and sorted, `toEqual(['jay-stack'])`. On failure the message lists file → token.
- **(a) Bin keys:** `Object.keys(pkg.bin).sort()` `toEqual(['jay-stack','jay-stack-cli'])`. `CLI_NAME` equals `'jay-stack'` and is one of the bin keys.
- **(c) Subcommands:** `.command('X` names extracted from the `cli.ts` text (text read only to extract names), sorted, `toEqual([...KNOWN_SUBCOMMANDS].sort())`.
- **(d) Library code:** over `stack-cli/lib/**/*.ts`, `findCliInvocations` tokens equal to `'jay-stack-cli'` `toEqual([])`.

### CHANGELOG

`stack-cli/CHANGELOG.md` `## Unreleased`: "Install the CLI as `jay-stack` (matches docs and `--help`); `jay-stack-cli` remains an alias. Setup hints print `jay-stack`."

## Verification Criteria

- VC-1: (a), (b) and (d) fail on the current tree and pass after Phases 2–3.
- VC-2: (c) and (e) pass with the hand-written expected values.
- VC-3: After the change, the repo-wide `git grep jay-stack-cli` leaves only the Deferred list, the non-invocation hits and the alias sentences.
- VC-4: create-jay tests pass with the updated `agent-guidance-*.md` fixtures.
- VC-5: `yarn confirm` passes.
- VC-6 (QA). Terminal transcripts are kept as local QA evidence outside the repo (CLI only, no video).
  - Build stack-cli and run `npm pack`. Save `tar tzf` (README present).
  - Install in a scratch project outside the repo. Save `ls node_modules/.bin | grep jay-stack`, `npx jay-stack --help` and `npx jay-stack-cli --help`. Both must show `Usage: jay-stack`.
  - Installs need registry access; on registry errors stop and ask.

## Scope Pre-mortem

- The Deferred list (scripts, spawns, plugin text, examples) keeps `jay-stack-cli`. It works via the alias; a future single-name migration gets its own DL.
- The test guards stack-cli README, `agent-kit-template` and `lib` only. Root docs, the create-jay skill and the template are fixed once and not guarded. Deferred: a repo-wide doc guard would need a home outside stack-cli.
- Windows `.cmd` shims ⚠️: assumed to be one per key.
- No version bump.

## Implementation Plan

1. **Phase 1 (red):**
   - add `cli-name.ts`
   - add a `find-cli-invocations.ts` stub returning `[]`
   - add the fixture and the test

   Confirm (e) and (a)/(b)/(d) are red.

2. **Phase 2:**
   - implement `findCliInvocations`
   - add the object `bin` and change `files` to `README.md`
   - switch `cli.ts` to `.name(CLI_NAME)` and `run-setup.ts` to `CLI_NAME`

   (a), (c), (d) and (e) go green.

3. **Phase 3:**
   - normalize every file in the In-scope table and add both alias sentences
   - update the create-jay fixtures together with `templates/CLAUDE.md`
   - add the CHANGELOG entry

   All green.

4. **Phase 4:**
   - run VC-3 to VC-6
   - replace the ⚠️ npm-bin claim with its result
   - append Implementation Results, including Claims falsified (already one: skills)
   - set status `[Implemented]` here and in the index
   - update `WORKSPACE.md`

## Examples

```
$ npx jay-stack validate       # works (new, documented)
$ npx jay-stack-cli validate   # works (alias)
```

✅ `npx jay-stack dev` in agent-kit-template ❌ `npx jay-stack-cli dev` there (test (b) fails)

## Trade-offs

- Two names vs. breaking projects: alias chosen, documented in one sentence.
- Guarding only stack-cli keeps the test in the package that owns the name; other text is fixed once.
- jay-feedback: the validation-equivalent is the repo test; agent-kit gets the alias sentence; no framework feature.

## Implementation Results

**Scope change (approved by product during implementation):** the examples' agent-kit copies (`examples/jay-stack/{design-system-demo,fake-shop}/agent-kit/**`; smoke-test's copy has no hits) are in scope, not deferred. They were regenerated with the real generator: the built `stack-cli/dist/index.js agent-kit`, run from each example folder. The copies were stale, so regeneration also brought unrelated churn (88 modified files, +4153 lines, plus 141 new guide files). As instructed, the change keeps only the CLI-name lines. The tracked copies were restored, and the same `jay-stack-cli <cmd>` → `jay-stack <cmd>` substitution plus the alias sentence were applied to them: 12 files, 45+/43−, and no line that doesn't mention `jay-stack`. Refreshing the stale copies in full is a separate follow-up.

**Review notes folded in:**

1. In `find-cli-invocations.ts` the subcommand alternation is sorted longest first, so `validate-plugin` is tried before `validate`. With `\b`, `validate` would otherwise also match inside `validate-plugin`, since `-` is a word boundary.
2. `fake-shop/package.json:12-13` `jay-stack-cli contracts` is already a command that doesn't exist. It is recorded under Deferred as a follow-up.
3. The TL;DR now says the `readme.md` → `README.md` change in `files` has no packaging effect.
4. The parse call is cited as "the final `program.parse(process.argv)`" instead of by line number.

**Deviations:**

- `stack-cli/README.md` install line said `npm install @jay-framework/stack-cli`, which is the wrong package name. It is fixed to `@jay-framework/jay-stack-cli`.
- create-jay has no CHANGELOG, so none was created. Its changes here are docs, template and test fixtures only.
- `cli.ts` imports `CLI_NAME` from `cli-name.ts`, as designed.

**Red → green:**

- With the old docs and `run-setup.ts` and the stub matcher, (a), (b) and (e) were red.
- With the real matcher and the old `run-setup.ts`, (a) and (d) were red.
- After Phase 2 and 3, all 5 of 5 `cli-bin-name.test.ts` tests passed.

**Gate:** `yarn confirm` green (exit 0). stack-cli 339/339 (17 files), create-jay 14/14.

**VC-3:** `git grep jay-stack-cli` now leaves only the Deferred list, the non-invocation hits and the alias sentences.

**VC-6:** passed. The packed tarball lists both `bin` keys and includes `README.md`; installed in a scratch project outside the repo, `npx jay-stack --help` and `npx jay-stack-cli --help` both exit 0 and print `Usage: jay-stack [options] [command]`.

**Claims falsified:** one, the round-1 "no skill files mention the CLI" (already recorded above). None new during implementation.

### Follow-up: full example refresh

The examples' agent-kit copies were then refreshed in full, as a separate change. Generated with the real generator, not edited by hand: after `yarn build`, `node ../../../packages/jay-stack/stack-cli/dist/index.js agent-kit` was run from each example folder. Result: design-system-demo 41 modified + 11 new, fake-shop 41 modified + 47 new, smoke-test 0 modified + 76 new (smoke-test had tracked only its index files, which came out unchanged after `yarn format`; its role guides are now committed like the other two examples). No tracked file was removed. No network or credentials were needed. In fake-shop the command also wrote `public/aiditor-add-menu-thumbnails/*.svg`; those are not agent-kit copies and nothing references them, so they are not committed. The new files were checked for absolute local paths, secrets and personal names: none. `cli-bin-name.test.ts` still passes. No CHANGELOG entry: examples are not published packages.
