import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'node-html-parser';
import { collectPartGroups, partChains } from '../lib/changes/parts.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'permissions');
const page = fs.readFileSync(path.join(dir, 'page.jay-html'), 'utf-8');

describe('partChains', () => {
    it('lists the file and each distinct chain once, in document order', () => {
        expect(partChains(page)).toEqual([
            [],
            ['price'],
            ['legal'],
            ['legal', 'contact'],
            ['legal', 'note'],
            ['note'],
        ]);
    });

    it('gives only the file for a page without markers', () => {
        expect(partChains('<html><body><p>x</p></body></html>')).toEqual([[]]);
    });
});

describe('collectPartGroups', () => {
    it('groups by the given names and keeps the full chains', () => {
        const groups = collectPartGroups(parse(page), new Set(['note']));
        expect(
            [...groups.values()].map((g) => ({
                chain: g.chain,
                elements: g.instances.length,
                fullChains: g.fullChains,
            })),
        ).toEqual([
            {
                chain: [],
                elements: 1,
                fullChains: [[], ['price'], ['legal'], ['legal', 'contact']],
            },
            { chain: ['note'], elements: 3, fullChains: [['legal', 'note'], ['note']] },
        ]);
    });
});
