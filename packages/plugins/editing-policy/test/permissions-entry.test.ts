import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { gzipSync } from 'zlib';
import { build, Rollup } from 'vite';
import * as api from '../lib/api.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, 'fixtures');
const read = (file: string) => fs.readFileSync(path.join(fixtures, file), 'utf-8');

async function bundle(): Promise<Rollup.OutputChunk> {
    const result = await build({
        root: path.join(here, '..'),
        configFile: path.join(here, '../vite.permissions.config.ts'),
        build: { write: false },
        logLevel: 'silent',
    });
    const chunks = (result as Rollup.RollupOutput[]).flatMap((r) => r.output);
    expect(chunks.map((c) => c.type)).toEqual(['chunk']);
    return chunks[0] as Rollup.OutputChunk;
}

/** The npm package of a module, or its place in this package. */
function origin(id: string): string {
    const npm = id.split('/node_modules/').pop()!;
    if (npm !== id) return npm.match(/^(@[^/]+\/)?[^/]+/)![0];
    return path.relative(path.join(here, '..'), id).split(path.sep)[0];
}

describe('the browser library (DL#291 §10)', () => {
    it('is one file with only the policy engine, minimatch inside', async () => {
        const { imports, dynamicImports, moduleIds } = await bundle();
        expect({ imports, dynamicImports }).toEqual({ imports: [], dynamicImports: [] });
        // A Node module would show up here as `__vite-browser-external`.
        const origins = new Set(moduleIds.filter((id) => !id.startsWith('\0')).map(origin));
        expect([...origins].sort()).toEqual([
            'balanced-match',
            'brace-expansion',
            'lib',
            'minimatch',
        ]);
    });

    it('is minified', async () => {
        const { code } = await bundle();
        expect(gzipSync(code).length).toBeLessThan(14 * 1024);
    });

    it('gives the same results as ./api, with the policy sent as JSON', async () => {
        const { code } = await bundle();
        const lib: typeof import('../lib/permissions-entry.js') = await import(
            /* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
        );
        const queries = [
            { policy: 'permissions/policy.md', cases: 'permissions/expected-at.json' },
            { policy: 'permissions/edits/policy.md', cases: 'permissions/edits/expected.json' },
        ];
        for (const { policy, cases } of queries) {
            const rows: Array<{ roles: string[]; file: string; parts: string[] }> = JSON.parse(
                read(cases),
            );
            const parsed = api.parsePolicy(read(policy));
            const ask = ({ permissionsAt, describeRole }: typeof lib, policy: api.PolicyFile) => ({
                at: rows.map((r) => permissionsAt(policy, r.roles, r.file, r.parts)),
                roles: Object.keys(policy.roles).map((r) => describeRole(policy, r)),
            });
            expect(ask(lib, JSON.parse(JSON.stringify(parsed)))).toEqual(ask(api, parsed));
        }
    });
});
