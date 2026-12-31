import { describe, it, expect } from 'vitest';
import { classifyChanges, classifyModifiedFile } from '../lib/changes/classify.js';
import { treeFromMap } from '../lib/changes/types.js';

const PATH = 'src/pages/page.jay-html';
const page = (body: string) => `<html><body>${body}</body></html>`;
const kinds = (before: string, after: string) =>
    classifyModifiedFile(PATH, page(before), page(after)).map((c) => c.kind);
const linkKinds = (address: string) => kinds('<a href="/a">x</a>', `<a href="${address}">x</a>`);

describe('addresses that run code are `code` (DL#291)', () => {
    it.each([
        'javascript:alert(1)',
        'JavaScript:alert(1)',
        'vbscript:msgbox(1)',
        '  javascript:alert(1)',
        'java\tscript:alert(1)',
        'java\nscript:alert(1)',
        '\u0001javascript:alert(1)',
        '&#106;avascript:alert(1)',
        '&#x6A;avascript:alert(1)',
        '&#0000106avascript:alert(1)',
        'javascript&colon;alert(1)',
        'java&Tab;script:alert(1)',
        'java&NewLine;script:alert(1)',
        '&amp;#106;avascript:alert(1)',
        '{empty}javascript:alert(1)',
        'java{empty}script:alert(1)',
    ])('href %j', (address) => {
        expect(linkKinds(address)).toEqual(['content', 'code']);
    });

    it.each([
        '/b',
        '#javascript:',
        '/search?q=javascript:alert(1)',
        'https://example.com/javascript:x',
        'mailto:a@example.com',
        '{url}',
        '&#99999999;',
    ])('not href %j', (address) => {
        expect(linkKinds(address)).toEqual(['content']);
    });

    it('only in an attribute that holds an address', () => {
        const alt = (text: string) => `<img src="/1.png" alt="${text}">`;
        expect(kinds(alt('Book'), alt('JavaScript: the good parts'))).toEqual(['content']);
        expect(kinds('<p>Book</p>', '<p>javascript:alert(1)</p>')).toEqual(['content']);
    });

    it.each([
        ['<img src="/1.png">', '<img src="javascript:a()">', ['content', 'code']],
        ['<p>x</p>', '<p>x <a href="javascript:a()">y</a></p>', ['content', 'code']],
        [
            '<svg><a xlink:href="/a"></a></svg>',
            '<svg><a xlink:href="javascript:a()"></a></svg>',
            ['design', 'code'],
        ],
        [
            '<svg><a><set attributeName="href" to="/a"></set></a></svg>',
            '<svg><a><set attributeName="href" to="javascript:a()"></set></a></svg>',
            ['design', 'code'],
        ],
        [
            '<svg><a><animate attributeName="href" values="/a;/b"></animate></a></svg>',
            '<svg><a><animate attributeName="href" values="/a;javascript:a()"></animate></a></svg>',
            ['design', 'code'],
        ],
        ['<form action="/a"></form>', '<form action="javascript:a()"></form>', ['design', 'code']],
        [
            '<button formaction="/a">x</button>',
            '<button formaction="javascript:a()">x</button>',
            ['design', 'code'],
        ],
        [
            '<iframe src="/a"></iframe>',
            '<iframe src="javascript:a()"></iframe>',
            ['design', 'code'],
        ],
        ['<object data="/a"></object>', '<object data="vbscript:a"></object>', ['design', 'code']],
        [
            '<iframe src="/a"></iframe>',
            '<iframe src="/a" srcdoc="&lt;script>a()&lt;/script>"></iframe>',
            ['design', 'code'],
        ],
    ])('%s → %s', (before, after, expected) => {
        expect(kinds(before, after)).toEqual(expected);
    });

    it('changing or removing one is `code`, and an edit beside it is not', () => {
        const link = (address: string, text = 'x') => `<a href="${address}">${text}</a>`;
        expect(kinds(link('javascript:a()'), link('javascript:b()'))).toEqual(['content', 'code']);
        expect(kinds(link('javascript:a()'), link('/a'))).toEqual(['content', 'code']);
        expect(kinds(link('javascript:a()'), link('javascript:a()', 'y'))).toEqual(['content']);
    });

    it('in a new page or component', () => {
        const added = (path: string, body: string) =>
            classifyChanges(treeFromMap({}), treeFromMap({ [path]: page(body) })).map(
                (c) => c.kind,
            );
        const link = '<a href="javascript:a()">x</a>';
        expect(added(PATH, link)).toEqual(['create', 'code']);
        expect(added('src/components/card/card.jay-html', link)).toEqual(['design', 'code']);
        expect(added(PATH, '<a href="/a">x</a>')).toEqual(['create']);
    });
});
