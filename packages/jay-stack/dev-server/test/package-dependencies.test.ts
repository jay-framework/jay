import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const packageDir = path.resolve(__dirname, '..');

describe('package.json', () => {
    it('lists every @jay-framework package that lib imports', () => {
        const libDir = path.join(packageDir, 'lib');
        const imported = (fs.readdirSync(libDir, { recursive: true }) as string[])
            .filter((file) => file.endsWith('.ts'))
            .map((file) => fs.readFileSync(path.join(libDir, file), 'utf-8'))
            .flatMap((source) => [
                ...source.matchAll(
                    /(?:\bfrom|\bimport|\bimport\()\s*['"](@jay-framework\/[^'"/]+)/g,
                ),
            ])
            .map(([, name]) => name);
        const { dependencies } = JSON.parse(
            fs.readFileSync(path.join(packageDir, 'package.json'), 'utf-8'),
        );
        const missing = [...new Set(imported)].filter((name) => !(name in dependencies));
        expect(missing.sort()).toEqual([]);
    });
});
