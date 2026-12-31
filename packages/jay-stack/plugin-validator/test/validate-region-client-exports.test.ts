import { describe, it, expect } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { validatePlugin } from '../lib';

const CONTRACT = 'name: thing\ntags:\n  - tag: title\n    type: data\n';
const STATIC = `
contracts:
  - name: thing
    contract: thing.jay-contract
    component: thing
`;
const DYNAMIC = `
dynamic_contracts:
  prefix: things
  component: thing
  generator: generator
`;
const REGION = `const thing = makeJayStackComponent().withProps().withSlowlyRender(async () => {});\n`;
const EXPORT = `export { thing };\n`;

/** The messages about the client entry of a plugin with these built files. */
async function problems(
    files: Record<string, string>,
    { capability = STATIC, client = true } = {},
): Promise<string[]> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-validator-test-'));
    const all: Record<string, string> = {
        'plugin.yaml': `name: test-plugin${capability}`,
        'package.json': JSON.stringify({
            name: '@jay-framework/test-plugin',
            type: 'module',
            exports: {
                '.': './dist/index.js',
                ...(client && { './client': './dist/index.client.js' }),
                './plugin.yaml': './plugin.yaml',
                './thing.jay-contract': './dist/thing.jay-contract',
            },
        }),
        'dist/thing.jay-contract': CONTRACT,
        ...files,
    };
    for (const [file, content] of Object.entries(all)) {
        fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        fs.writeFileSync(path.join(dir, file), content);
    }
    const { errors } = await validatePlugin({ pluginPath: dir });
    return errors.map((e) => e.message).filter((m) => /"\.\/client"/.test(m));
}

describe('client exports of region components', () => {
    const missing = (name: string) => [
        `Component "thing" of contract "${name}" is not exported from the "./client" entry, ` +
            `so a page with a <jay:…> region of it fails in the browser`,
    ];

    it('reports a component that can be a region', async () => {
        const files = { 'dist/index.js': REGION + EXPORT, 'dist/index.client.js': 'export {};\n' };
        expect(await problems(files)).toEqual(missing('thing'));
        expect(await problems(files, { capability: DYNAMIC })).toEqual(missing('things'));
    });

    it('finds the component in another file of the build', async () => {
        const client = { 'dist/index.client.js': 'export const other = 1;\n' };
        expect(
            await problems({
                ...client,
                'dist/index.js': `import { t as x } from './chunk.js';\nexport { x as thing };\n`,
                'dist/chunk.js': `${REGION}export { thing as t };\n`,
            }),
        ).toEqual(missing('thing'));
        expect(
            await problems({
                ...client,
                'dist/index.js': `export * from './thing.js';\n`,
                'dist/thing.js': `export ${REGION}`,
            }),
        ).toEqual(missing('thing'));
    });

    it.each([
        ['a list', 'const a = 1;\nexport { a as thing };\n'],
        ['a constant', 'export const thing = 1;\n'],
        ['a re-export', `export { thing } from './thing.js';\n`],
        ['possibly an export *', `export * from './thing.js';\n`],
    ])('accepts a component exported by %s', async (_, client) => {
        expect(
            await problems({ 'dist/index.js': REGION + EXPORT, 'dist/index.client.js': client }),
        ).toEqual([]);
    });

    it.each([
        [
            'is for a page only',
            `const thing = makeJayStackComponent().withLoadParams(p).withSlowlyRender(r);\n`,
        ],
        ['is not a full-stack component', `const thing = makeJayComponent(render, constructor);\n`],
        ['has a value that is not known', `const thing = create();\n`],
    ])('accepts a missing component that %s', async (_, component) => {
        const files = {
            'dist/index.js': component + EXPORT,
            'dist/index.client.js': 'export {};\n',
        };
        expect(await problems(files)).toEqual([]);
    });

    it('leaves a plugin without a client entry to the rule of DL#179', async () => {
        expect(await problems({ 'dist/index.js': REGION + EXPORT }, { client: false })).toEqual([]);
    });
});
