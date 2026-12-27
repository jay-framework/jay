#!/usr/bin/env node

/**
 * Checks that every package built with Vite lists each `@jay-framework/*` package it depends on in
 * `rollupOptions.external` (DL#286). A missing entry inlines that package into the importer's
 * dist: module-level state (caches, registries, runtime singletons) then exists twice, and an edit
 * to the inlined package needs every importer rebuilt.
 *
 * Reads the vite.config.ts text: an entry counts when the config quotes the package name or has a
 * regex literal that matches it (e.g. /^@jay-framework\/compiler-/).
 *
 * Usage: node scripts/check-externals.mjs
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const PACKAGE_GROUPS = [
  'packages/runtime',
  'packages/compiler',
  'packages/jay-stack',
  'packages/plugins',
];
const REGEX_LITERAL = /\/(\^@jay-framework(?:\\\/|\/)[^/\n]*)\//g;

function isExternal(config, dep) {
  if (config.includes(`'${dep}'`) || config.includes(`"${dep}"`)) return true;
  for (const [, source] of config.matchAll(REGEX_LITERAL)) {
    if (new RegExp(source).test(dep)) return true;
  }
  return false;
}

let failures = 0;
for (const group of PACKAGE_GROUPS) {
  for (const dir of readdirSync(path.join(ROOT, group))) {
    const pkgDir = path.join(ROOT, group, dir);
    const configFile = path.join(pkgDir, 'vite.config.ts');
    if (!existsSync(configFile)) continue;
    const json = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf-8'));
    const config = readFileSync(configFile, 'utf-8');
    const deps = Object.keys({ ...json.dependencies, ...json.peerDependencies }).filter(
      (dep) => dep.startsWith('@jay-framework/') && dep !== json.name,
    );
    const missing = deps.filter((dep) => !isExternal(config, dep));
    if (!missing.length) continue;
    failures++;
    console.error(
      `${group}/${dir}/vite.config.ts: not in rollupOptions.external: ${missing.join(', ')}`,
    );
  }
}

if (failures) {
  console.error(
    `\n${failures} package(s) would inline a @jay-framework dependency into their dist. Add each to rollupOptions.external.`,
  );
  process.exit(1);
}
console.log('All @jay-framework dependencies are external.');
