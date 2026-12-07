# Design Log #258 — npm Package Metadata and Skill "When to Use"

**Status: [Design]**. Source: ora scan of `jay-framework.dev`, 2026-12-07.

## Decisions for the Implementer (TL;DR)

1. Add `homepage`, `repository` (with `directory`), `bugs` and `keywords` to all 45
   `packages/*/*/package.json` files. `create-jay` and `@jay-framework/jay-stack-cli` (the two `bin`
   packages) also get the `"cli"` keyword.
2. Prevention: `scripts/check-package-metadata.mjs` fails when a non-private package lacks `homepage` or
   `repository.directory`. It runs in `yarn confirm` and before publishing (`scripts/publish.cjs`), so a new
   package can't ship without the fields.
3. The `jay` skill description leads with "Use when …".

## Problem

ora found **no npm SDK and no CLI** for Jay (`npm-sdk-package`, `cli-tool`; about 3.4 points), although
we publish 45 packages, including the `create-jay` and `@jay-framework/jay-stack-cli` CLIs. Agents confirm
that a package is official by its `homepage`/`repository`. **None of the 45 `packages/*/*/package.json`
files set `homepage`, `repository` or `bugs`** (✅ verified 2026-12-07: `grep -L '"homepage"'` and
`grep -L '"repository"'` match all 45; none is `"private": true`). `jay-framework/wix` probably has the
same gap.

Separately, `agent-instruction` lost points because the published `jay` skill's description
(`packages/jay-stack/create-jay/skills/jay/SKILL.md:3`) says _what_ the skill does but not _when to use it_.

## Prior Art / Adjacent Mechanisms

- `scripts/` already holds repo-level checks and publish helpers (`check-urls.mjs`, `publish.cjs`,
  `publish-staged.mjs`). The new check sits beside them. No framework or `jay-stack validate` change: this
  is about Jay's own packages, not user projects.

## Design

1. Every published `package.json`:
   ```json
   "homepage": "https://jay-framework.dev",
   "repository": { "type": "git", "url": "git+https://github.com/jay-framework/jay.git", "directory": "packages/<group>/<name>" },
   "bugs": "https://github.com/jay-framework/jay/issues",
   "keywords": ["jay", "jay-stack"]
   ```
   `create-jay` and `@jay-framework/jay-stack-cli` add `"cli"` to `keywords`.
2. Prevention: `scripts/check-package-metadata.mjs` (see TL;DR 2).
3. Skill description: lead with a "Use when …" clause (≤1024 chars), e.g.

   > Use when the user asks to create, scaffold or start a new Jay / Jay Stack website or app. Checks the
   > preconditions, runs the non-interactive `npm create jay` command, then hands off to the in-project
   > CLAUDE.md and agent-kit.

   The website then re-runs `npm run publish:skills` so the published digest updates.

4. One-off follow-ups outside this repo: list the `jay` skill on skills.sh (`npx skills add`), and add an
   agent-plugins.org `plugin.json` that bundles it. Both are bonus checks.

## Implementation Plan

1. A one-off script (or the check in `--fix` mode) writes the fields into all 45 `package.json` files.
2. Add `check-package-metadata.mjs`; wire it into `confirm` and `publish.cjs`.
3. Update the `jay` skill description.

## Verification

- `node scripts/check-package-metadata.mjs` passes; removing `homepage` from one package fails it.
- After the next release, `npm view @jay-framework/jay-stack-cli homepage repository` shows the values.
- ora `npm-sdk-package`, `cli-tool` and `agent-instruction` pass after the next scan.

## Trade-offs

- Pure metadata: no runtime risk. It takes effect with the next release.
