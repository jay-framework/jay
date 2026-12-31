import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { buildSlugIndex, parseDataFile } from '../lib/parse-data';
import { loadSchema } from '../lib/load-schema';
import { resolveReferences } from '../lib/resolve-references';

const articlesDir = path.join(__dirname, 'fixtures', 'repeated-links', 'articles');

async function resolveArticle(slug: string) {
    const { tags, slugField } = await loadSchema(articlesDir);
    const rows = buildSlugIndex(
        await parseDataFile(path.join(articlesDir, 'data.yaml')),
        slugField,
    );
    return resolveReferences(rows.get(slug)!, tags, articlesDir);
}

describe('several links to one item', () => {
    const jane = { slug: 'jane', name: 'Jane Doe' };
    const twice = {
        slug: 'twice',
        author: jane,
        editor: jane,
        reviews: [
            { id: '1', by: jane },
            { id: '2', by: jane },
        ],
    };

    it('from one row and from its nested items', async () => {
        expect(await resolveArticle('twice')).toEqual(twice);
    });

    it('to an item that has links itself', async () => {
        expect(await resolveArticle('same-article-twice')).toEqual({
            slug: 'same-article-twice',
            related: twice,
            next: twice,
        });
    });

    it('a cycle through another row is still an error', async () => {
        await expect(resolveArticle('cycle-start')).rejects.toThrow(
            /^Circular reference detected: .*data\.yaml:cycle-end\n/,
        );
    });
});
