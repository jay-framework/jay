#!/usr/bin/env node

/**
 * Checks that every published (non-private) workspace package carries the npm metadata agents use to
 * confirm a package is official: homepage, repository (with directory), bugs and keywords (DL #258).
 *
 * Usage:
 *   node scripts/check-package-metadata.mjs          # report and exit 1 on any missing field
 *   node scripts/check-package-metadata.mjs --fix    # write the missing fields into package.json
 */

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const HOMEPAGE = 'https://jay-framework.dev';
const REPO_URL = 'git+https://github.com/jay-framework/jay.git';
const BUGS = 'https://github.com/jay-framework/jay/issues';
const BASE_KEYWORDS = ['jay', 'jay-stack'];
const INSERT_AFTER = ['license', 'description', 'version', 'name'];

function publishedPackages() {
  const output = execSync('yarn workspaces list --json', { cwd: ROOT, encoding: 'utf-8' });
  return output
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((ws) => ws.location !== '.')
    .map((ws) => {
      const file = path.join(ROOT, ws.location, 'package.json');
      return { location: ws.location, file, json: JSON.parse(readFileSync(file, 'utf-8')) };
    })
    .filter((pkg) => !pkg.json.private);
}

// Every package that ships a `bin` is a CLI and says so in its keywords.
function expectedKeywords(json) {
  return json.bin ? [...BASE_KEYWORDS, 'cli'] : BASE_KEYWORDS;
}

function problems({ location, json }) {
  const found = [];
  if (!json.homepage) found.push('homepage');
  if (!json.repository?.url) found.push('repository.url');
  if (json.repository?.directory !== location)
    found.push(`repository.directory (expected "${location}")`);
  if (!json.bugs) found.push('bugs');
  const keywords = json.keywords ?? [];
  const missing = expectedKeywords(json).filter((k) => !keywords.includes(k));
  if (missing.length) found.push(`keywords (missing ${missing.join(', ')})`);
  return found;
}

function withMetadata({ location, json }) {
  const keywords = [...(json.keywords ?? [])];
  for (const k of expectedKeywords(json)) if (!keywords.includes(k)) keywords.push(k);
  const fields = {
    homepage: json.homepage ?? HOMEPAGE,
    repository: { type: 'git', url: REPO_URL, ...json.repository, directory: location },
    bugs: json.bugs ?? BUGS,
    keywords,
  };
  // Re-insert the fields after the first present anchor so package.json stays readable.
  const anchor = INSERT_AFTER.find((key) => key in json);
  const result = {};
  for (const [key, value] of Object.entries(json)) {
    if (key in fields) continue;
    result[key] = value;
    if (key === anchor) Object.assign(result, fields);
  }
  return result;
}

const fix = process.argv.includes('--fix');
let failures = 0;
for (const pkg of publishedPackages()) {
  const found = problems(pkg);
  if (!found.length) continue;
  if (fix) {
    writeFileSync(pkg.file, JSON.stringify(withMetadata(pkg), null, 2) + '\n');
    console.log(`fixed ${pkg.json.name}: ${found.join('; ')}`);
  } else {
    failures++;
    console.error(`${pkg.json.name} (${pkg.location}): missing ${found.join('; ')}`);
  }
}

if (failures) {
  console.error(
    `\n${failures} package(s) lack npm metadata (DL #258). Run: node scripts/check-package-metadata.mjs --fix`,
  );
  process.exit(1);
}
console.log(fix ? 'Package metadata fixed.' : 'Package metadata OK.');
