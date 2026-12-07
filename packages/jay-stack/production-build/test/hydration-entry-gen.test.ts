import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { generateRouteHydrationEntry } from '../lib/builder/hydration-entry-gen';

const FIXTURES = path.join(__dirname, 'fixtures', 'hydration-entry');

async function generate(enableAutomation: boolean): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'jay-hydration-entry-'));
    const outputPath = path.join(dir, 'route.entry.ts');
    await generateRouteHydrationEntry({
        hydrateImport: 'jay-route-hydrate',
        pageModulePath: './page',
        trackByMap: { items: 'id' },
        outputPath,
        clientInits: [{ modulePath: '@acme/webmcp/client', exportName: 'init', key: 'webmcp' }],
        enableAutomation,
    });
    const code = await fs.readFile(outputPath, 'utf-8');
    await fs.rm(dir, { recursive: true, force: true });
    return code;
}

async function fixture(name: string): Promise<string> {
    return fs.readFile(path.join(FIXTURES, name), 'utf-8');
}

describe('generateRouteHydrationEntry (DL#259)', () => {
    it('does not import runtime-automation without an automation plugin', async () => {
        expect(await generate(false)).toEqual(await fixture('without-automation.entry.ts.txt'));
    });

    it('wraps the page with automation and dispatches jay:automation-ready', async () => {
        expect(await generate(true)).toEqual(await fixture('with-automation.entry.ts.txt'));
    });
});
