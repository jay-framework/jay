# Design Log #258 — npm Package Metadata and Skill "When to Use"

**Status: [Design]**. Source: ora scan of `jay-framework.dev`, 2026-12-07.

## Problem

ora found **no npm SDK and no CLI** for Jay (`npm-sdk-package`, `cli-tool`; about 3.4 points), although
we publish 45 `@jay-framework/*` packages, `jay-stack` and `create-jay`. Agents confirm that a package is
official by its `homepage`/`repository`. **None of the 45 `packages/*/*/package.json` files set
`homepage`, `repository` or `bugs`** (✅ verified 2026-12-07: `grep -L '"homepage"'` matches all 45).
`jay-framework/wix` probably has the same gap.

Separately, `agent-instruction` lost points because the published `jay` skill's description
(`packages/jay-stack/create-jay/skills/jay/SKILL.md`) says *what* the skill does but not *when to use it*.

## Design

1. Every published `package.json`:
   ```json
   "homepage": "https://jay-framework.dev",
   "repository": { "type": "git", "url": "git+https://github.com/jay-framework/jay.git", "directory": "packages/<group>/<name>" },
   "bugs": "https://github.com/jay-framework/jay/issues",
   "keywords": ["jay", "jay-stack"]
   ```
   `create-jay` and `jay-stack-cli` add `"cli"` to `keywords`.
2. Prevention: a repo check (in `scripts/`, run in CI) that fails when a non-private package lacks
   `homepage` or `repository.directory`.
3. Skill description: lead with a "Use when …" clause (≤1024 chars), e.g.
   > Use when the user asks to create, scaffold or start a new Jay / Jay Stack website or app. Checks the
   > preconditions, runs the non-interactive `npm create jay` command, then hands off to the in-project
   > CLAUDE.md and agent-kit.

   The website then re-runs `npm run publish:skills` so the published digest updates.
4. One-off follow-ups outside this repo: list the `jay` skill on skills.sh (`npx skills add`), and add an
   agent-plugins.org `plugin.json` that bundles it. Both are bonus checks.

## Trade-offs

- Pure metadata: no runtime risk. It takes effect with the next release.
