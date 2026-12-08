import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { buildSharedChunks } from '../lib/builder/shared-chunks-build';

describe('buildSharedChunks', () => {
    it('maps packages whose chunk name extends another package name (DL#259)', async () => {
        const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jay-shared-chunks-'));
        try {
            const { manifest } = await buildSharedChunks(outputDir, outputDir, false, [
                '@jay-framework/runtime-automation',
            ]);

            expect(manifest['@jay-framework/runtime']).toMatch(/^runtime-.+\.js$/);
            expect(manifest['@jay-framework/runtime']).not.toMatch(/^runtime_automation/);
            expect(manifest['@jay-framework/runtime-automation']).toMatch(
                /^runtime_automation-.+\.js$/,
            );
        } finally {
            await fs.rm(outputDir, { recursive: true, force: true });
        }
    });
});
