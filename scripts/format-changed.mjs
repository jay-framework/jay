#!/usr/bin/env node

/**
 * Run prettier on the files changed since a base ref (default origin/main): committed changes on the
 * branch, plus staged, unstaged and untracked files. The format step of `yarn confirm:changed` —
 * `yarn format` rewrites the whole repo and takes about a minute.
 *
 * Usage: node scripts/format-changed.mjs [base-ref]
 */

import { execFileSync } from 'child_process';
import { existsSync } from 'fs';

const base = process.argv[2] ?? 'origin/main';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf-8' }).split('\n').filter(Boolean);
}

const changed = new Set([
  ...git('diff', '--name-only', '--diff-filter=ACMR', `${base}...HEAD`),
  ...git('diff', '--name-only', '--diff-filter=ACMR', 'HEAD'),
  ...git('ls-files', '--others', '--exclude-standard'),
]);
const files = [...changed].filter((file) => existsSync(file));

if (files.length === 0) {
  console.log(`No files changed since ${base}`);
} else {
  execFileSync('npx', ['prettier', '--write', '--ignore-unknown', ...files], { stdio: 'inherit' });
}
