import fs from 'node:fs';
import path from 'node:path';

/**
 * Opt-in source mode for package tests: `JAY_TEST_FROM_SOURCE=1 yarn vitest run`.
 *
 * By default a test loads other `@jay-framework/*` packages from their built `dist/`, so an edit to an
 * upstream package is invisible until that package is rebuilt. In source mode they resolve to `lib/`
 * sources, and the edit is tested without any build.
 *
 * Covers the runtime, compiler and jay-stack packages. Plugins still load from `dist/`: plugin
 * resolution, copied contracts/actions and generated definitions all live there. Code run by a child
 * process (bins such as `jay-cli`) also still uses `dist/`.
 *
 * Imported by relative path from each package's vite.config.ts, so it uses only node built-ins.
 */

const MONOREPO_ROOT = path.resolve(__dirname, '..');
const SOURCE_PACKAGE_GROUPS = ['packages/runtime', 'packages/compiler', 'packages/jay-stack'];
// Subpath exports whose source file is not lib/<subpath>.ts
const SUBPATH_SOURCES: Record<string, string> = {
    '@jay-framework/reactive/tracing': 'packages/runtime/reactive/lib/reactive-with-tracing.ts',
};
/** Inner Vite servers (dev-server's createViteServer) read the alias from this variable. */
export const SOURCE_ALIAS_ENV = 'JAY_SOURCE_ALIAS';

interface SourceAlias {
    find: RegExp;
    replacement: string;
}

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

function sourceAliases(): SourceAlias[] {
    const entries: Array<[string, string]> = Object.entries(SUBPATH_SOURCES).map(
        ([name, source]) => [name, path.join(MONOREPO_ROOT, source)],
    );
    for (const group of SOURCE_PACKAGE_GROUPS) {
        const groupDir = path.join(MONOREPO_ROOT, group);
        for (const dir of fs.readdirSync(groupDir)) {
            const packageJsonPath = path.join(groupDir, dir, 'package.json');
            const entry = path.join(groupDir, dir, 'lib/index.ts');
            if (!fs.existsSync(packageJsonPath) || !fs.existsSync(entry)) continue;
            const { name } = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
            if (name?.startsWith('@jay-framework/')) entries.push([name, entry]);
        }
    }
    return entries.map(([name, replacement]) => ({
        find: new RegExp(`^${escapeRegExp(name)}$`),
        replacement,
    }));
}

/**
 * The `resolve` section for a package's vite.config.ts. Empty unless vitest runs with
 * `JAY_TEST_FROM_SOURCE=1`, so builds and default test runs are unaffected.
 */
export function testSourceResolve(): { alias?: SourceAlias[] } {
    if (!process.env.VITEST || process.env.JAY_TEST_FROM_SOURCE !== '1') return {};
    const alias = sourceAliases();
    process.env[SOURCE_ALIAS_ENV] = JSON.stringify(
        alias.map(({ find, replacement }) => [find.source, replacement]),
    );
    return { alias };
}
