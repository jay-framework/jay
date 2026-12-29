// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SlowRenderCache } from '../lib';

describe('SlowRenderCache', () => {
    /**
     * Bug: the cache reads its metadata up to the first `</script>`, so a value containing one was cut.
     * Found in: DL#300.
     * Expected: the entry read back equals the stored one.
     * Actual: `get` threw a JSON syntax error, and the second request for the page answered 500.
     */
    it.each([
        ['plain text', 'hello'],
        ['script tags', 'x</script><script>y</script>'],
        ['a comment', '<!--<script>'],
        ['a line separator', 'x\u2028y'],
    ])('reads back what it stored: %s', async (_name, text) => {
        const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jay-slow-cache-'));
        try {
            const source = path.join(root, 'pages', 'page.jay-html');
            const cache = new SlowRenderCache(path.join(root, 'cache'), path.join(root, 'pages'));
            const stored = await cache.set(
                source,
                {},
                '<html><head></head><body><p>a</p></body></html>',
                { bio: text },
                { [text]: text },
            );

            expect(await cache.get(source, {})).toEqual({
                ...stored,
                preRenderedContent: expect.stringMatching(/<body><p>a<\/p><\/body>/),
            });
        } finally {
            await fs.rm(root, { recursive: true, force: true });
        }
    });
});
