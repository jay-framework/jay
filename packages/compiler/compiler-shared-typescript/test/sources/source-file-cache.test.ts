import path from 'path';
import os from 'os';
import fs from 'fs';
import { SourceFileCache } from '../../lib';

const FIXTURES = path.resolve(__dirname, '../fixtures/sources');

function componentFiles(project: string, jayHtml = 'page.jay-html'): string[] | undefined {
    const root = path.join(FIXTURES, project);
    const code = new SourceFileCache(root).componentCode(path.join(root, jayHtml));
    return code?.files.map((file) => file.relativePath);
}

describe('SourceFileCache.componentCode', () => {
    it('follows relative imports and re-exports, .ts and .js, each file once, entry first', () => {
        expect(componentFiles('chain')).toEqual([
            'page.ts',
            'lib/dom-helpers.js',
            'lib/clock.ts',
            'lib/format.ts',
            'lib/widgets/index.ts',
            'lib/barrel.ts',
            'lib/deep.tsx',
        ]);
    });

    it('ends on an import cycle', () => {
        expect(componentFiles('cycle')).toEqual(['page.ts', 'a.ts', 'b.ts']);
    });

    it('does not leave the project root', () => {
        expect(componentFiles('outside/project')).toEqual(['page.ts']);
    });

    it('does not enter node_modules', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dl284-'));
        fs.mkdirSync(path.join(root, 'node_modules/dep'), { recursive: true });
        fs.writeFileSync(path.join(root, 'node_modules/dep/index.js'), 'export const a = 1;');
        fs.writeFileSync(path.join(root, 'page.ts'), "import './node_modules/dep/index.js';");
        const code = new SourceFileCache(root).componentCode(path.join(root, 'page.jay-html'));
        expect(code?.files.map((file) => file.relativePath)).toEqual(['page.ts']);
    });

    it('uses <name>.ts beside <name>.jay-html, else page.ts', () => {
        expect(componentFiles('headfull', 'card.jay-html')).toEqual(['card.ts']);
        expect(componentFiles('headfull', 'other.jay-html')).toEqual(['page.ts']);
    });

    it('is undefined without a component file', () => {
        expect(componentFiles('none')).toBe(undefined);
    });

    it('parses each file once, also across components', () => {
        const root = path.join(FIXTURES, 'headfull');
        const cache = new SourceFileCache(root);
        const first = cache.componentCode(path.join(root, 'page.jay-html'))!;
        const second = cache.componentCode(path.join(root, 'other.jay-html'))!;
        expect(second.entry).toBe(first.entry);
        expect(second.entry.resolver).toBe(first.entry.resolver);
        expect(cache.get(path.join(root, 'page.ts'))).toBe(first.entry);
    });

    it('get returns undefined for an unreadable file', () => {
        expect(new SourceFileCache(FIXTURES).get(path.join(FIXTURES, 'missing.ts'))).toBe(
            undefined,
        );
    });
});
