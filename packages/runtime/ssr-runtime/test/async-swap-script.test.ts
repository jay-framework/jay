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

    /**
     * Bug: content swapped into a table lost its `<tr>` and `<td>` tags, and an SVG element became
     *   an HTML element, because the script parsed it inside a `<div>`.
     * Found in: DL#301.
     * Expected: the element replaces the placeholder in place, with its tags and namespace.
     * Actual: the bare text replaced the placeholder; `<text>` was an HTMLUnknownElement.
     */
    describe('keeps the element in its parent (DL#301)', () => {
        /** Swaps `html` for the placeholder `before` inside `parent`, returns `parent`. */
        function swappedIn(parent: string, before: string, html: string): Element {
            const [open, close] = parent.split('|');
            swapped(html, 'p1', open + before + close);
            return document.querySelector('main')!.firstElementChild!;
        }

        it.each([
            [
                'a row in a tbody',
                '<table><tbody>|</tbody></table>',
                '<tr jay-async="p1:pending"><td>Loading</td></tr>',
                '<tr><td>row</td></tr>',
            ],
            [
                'a row in a tbody, no loading',
                '<table><tbody>|</tbody></table>',
                '<template jay-async="p1:pending"></template>',
                '<tr><td>row</td></tr>',
            ],
            [
                'a cell in a row',
                '<table><tbody><tr>|</tr></tbody></table>',
                '<td jay-async="p1:pending">Loading</td>',
                '<td>cell</td>',
            ],
            [
                'an item in a list',
                '<ul>|</ul>',
                '<li jay-async="p1:pending">Loading</li>',
                '<li>item</li>',
            ],
            [
                'an option in a select',
                '<select>|</select>',
                '<option jay-async="p1:pending">Loading</option>',
                '<option>choice</option>',
            ],
            [
                'a span in a paragraph',
                '<p>|</p>',
                '<span jay-async="p1:pending">Loading</span>',
                '<span>note</span>',
            ],
            [
                'an absent block',
                '<table><tbody>|</tbody></table>',
                '<tr jay-async="p1:pending"><td>Loading</td></tr>',
                '<template></template>',
            ],
        ])('%s', (_name, parent, before, html) => {
            const [open, close] = parent.split('|');
            expect(swappedIn(parent, before, html).outerHTML).toEqual(open + html + close);
        });

        it('a text in an svg is an SVG element', () => {
            const svg = swappedIn(
                '<svg>|</svg>',
                '<text jay-async="p1:pending">Loading</text>',
                '<text x="0">label</text>',
            );
            expect(svg.outerHTML).toEqual('<svg><text x="0">label</text></svg>');
            expect(svg.firstElementChild!.namespaceURI).toEqual('http://www.w3.org/2000/svg');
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
