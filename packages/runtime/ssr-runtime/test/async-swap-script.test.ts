// @vitest-environment jsdom
import { asyncSwapScript } from '../lib';

describe('asyncSwapScript', () => {
    /** Parses a page the way a browser does, runs its script and returns the content of `<main>`. */
    function swapped(html: string, id = 'p1', placeholders = pending('p1')): string {
        document.body.innerHTML = `<main>${placeholders}</main>${asyncSwapScript(id, html)}`;
        new Function(document.querySelector('main + script')!.textContent!)();
        return document.querySelector('main')!.innerHTML;
    }
    const pending = (id: string) => `<div jay-async="${id}:pending">Loading</div>`;

    // P16: generates valid script tag
    it('generates a valid script tag', () => {
        const result = asyncSwapScript('p1', '<span>content</span>');
        expect(result).toMatch(/^<script>.*<\/script>$/);
    });

    // P18, P19: replaces the placeholder of its own property only
    it('replaces the correct placeholder element', () => {
        expect(swapped('<b>two</b>', 'p2', pending('p1') + pending('p2'))).toEqual(
            `${pending('p1')}<b>two</b>`,
        );
    });

    // P20: handles complex multi-element HTML
    it('handles complex HTML content', () => {
        const html = '<div><h1>Title</h1><p>Content with &amp; entities</p></div>';
        expect(swapped(html)).toEqual(html);
    });

    /**
     * Bug: a line break in the HTML made the script a syntax error, and `</script>` ended it early,
     *   so the pending content was never replaced.
     * Found in: DL#299 (case C).
     * Expected: the placeholder is replaced by the HTML, unchanged.
     * Actual: the placeholder stayed.
     */
    describe('keeps the HTML unchanged (P17, DL#299)', () => {
        it.each([
            ['quotes', `<p title="a">it's</p>`],
            ['a backslash', '<p>path\\to\\file</p>'],
            ['a newline', '<p>one\ntwo</p>'],
            ['a line separator', '<p>one\u2028two</p>'],
            ['a script', '<p><script>var x = 1;</script></p>'],
            ['a comment holding a script tag', '<p><!-- <script> --></p>'],
        ])('with %s', (_name, html) => {
            expect(swapped(html)).toEqual(html);
        });
    });

    it('triggers hydration callback', () => {
        const hydrated: string[] = [];
        (window as any).__jay = { hydrateAsync: (id: string) => hydrated.push(id) };
        swapped('<span>x</span>');
        delete (window as any).__jay;
        expect(hydrated).toEqual(['p1']);
    });
});
