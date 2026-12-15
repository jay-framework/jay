import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createViteForCli } from '../lib/vite-factory';

/** A project whose node_modules/.vite/deps holds a running dev server's pre-bundled dep. */
function projectWithOptimizedDeps(): { projectRoot: string; depFile: string } {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jay-vite-factory-'));
    fs.writeFileSync(path.join(projectRoot, 'package.json'), '{"name":"cli-cache-test"}');
    fs.writeFileSync(path.join(projectRoot, 'tsconfig.json'), '{"compilerOptions":{}}');
    const depsDir = path.join(projectRoot, 'node_modules', '.vite', 'deps');
    fs.mkdirSync(depsDir, { recursive: true });
    const depFile = path.join(depsDir, '@jay-framework_runtime.js');
    fs.writeFileSync(depFile, 'export {};');
    return { projectRoot, depFile };
}

describe('createViteForCli', () => {
    it('leaves the shared deps cache of a running dev server untouched (DL#266)', async () => {
        const { projectRoot, depFile } = projectWithOptimizedDeps();
        try {
            const vite = await createViteForCli({ projectRoot });
            await vite.close();
            expect(fs.existsSync(depFile)).toEqual(true);
        } finally {
            fs.rmSync(projectRoot, { recursive: true, force: true });
        }
    });
});
