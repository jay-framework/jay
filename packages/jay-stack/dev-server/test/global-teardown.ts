import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { readdirSync, rmSync } from 'fs';

const testDir = dirname(fileURLToPath(import.meta.url));

// The dev server writes `agent-kit/` (plugins index, design-system index, materialized contracts),
// `build/`, saved freezes (`.jay-workbench/`) and Vite's pre-bundled deps (`node_modules/.vite`) into each fixture it starts against. These
// are generated artifacts with no test value — nothing asserts on them — and they are gitignored. Remove them from every fixture once the whole run finishes so
// the working tree stays clean. This runs as a vitest `globalTeardown` (once, after all test files) because
// each test file runs in its own worker, so a per-file `afterAll` would miss artifacts other files generate.
export function teardown() {
    for (const entry of readdirSync(testDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        for (const generated of ['agent-kit', 'build', 'node_modules', '.jay-workbench']) {
            rmSync(resolve(testDir, entry.name, generated), { recursive: true, force: true });
        }
    }
    removeProjectCopies(testDir);
    removeProjectCopies(resolve(testDir, 'fixtures'));
}

/**
 * Tests that edit a project run on a `tmp-*` copy of its fixture, made next to it so its tsconfig and
 * workspace packages still resolve. A test removes its copy when it stops the server; a run that
 * fails during setup, or is killed, leaves it behind.
 */
function removeProjectCopies(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory() && entry.name.startsWith('tmp-'))
            rmSync(resolve(dir, entry.name), { recursive: true, force: true });
    }
}
