import { MarkdownBuilder } from '../lib';

/** DL#257 — the markdown builder the compiled markdown element writes to. */
function build(write: (md: MarkdownBuilder) => void): string {
    const md = new MarkdownBuilder();
    write(md);
    return md.toString();
}

describe('MarkdownBuilder', () => {
    it('writes nothing for an empty tree', () => {
        expect(build(() => {})).toEqual('');
    });

    it('escapes a paragraph that would read as a heading or list', () => {
        const out = build((md) => {
            md.open('p');
            md.text('# not a heading');
            md.close();
            md.open('p');
            md.text('- not a list');
            md.close();
        });
        expect(out).toEqual('\\# not a heading\n\n\\- not a list\n');
    });

    it('fences inline code that holds backticks', () => {
        const out = build((md) => {
            md.open('p');
            md.open('code');
            md.text('a `b` c');
            md.close();
            md.close();
        });
        expect(out).toEqual('``a `b` c``\n');
    });

    it('writes a link with no text as an autolink and drops javascript: links', () => {
        const out = build((md) => {
            md.open('p');
            md.open('a', { href: 'https://x.dev' });
            md.close();
            md.text(' ');
            md.open('a', { href: 'javascript:alert(1)' });
            md.text('click');
            md.close();
            md.close();
        });
        expect(out).toEqual('<https://x.dev> click\n');
    });

    it('wraps a link destination with spaces in angle brackets', () => {
        const out = build((md) => {
            md.open('a', { href: '/a b' });
            md.text('x');
            md.close();
        });
        expect(out).toEqual('[x](</a b>)\n');
    });

    it('numbers an ordered list from its start attribute', () => {
        const out = build((md) => {
            md.open('ol', { start: 3 });
            for (const t of ['c', 'd']) {
                md.open('li');
                md.text(t);
                md.close();
            }
            md.close();
        });
        expect(out).toEqual('3. c\n4. d\n');
    });

    it('indents the blocks of a multi-block list item', () => {
        const out = build((md) => {
            md.open('ul');
            md.open('li');
            md.open('p');
            md.text('first');
            md.close();
            md.open('p');
            md.text('second');
            md.close();
            md.close();
            md.close();
        });
        expect(out).toEqual('- first\n  second\n');
    });

    it('emits raw markdown blocks as is, between blank lines', () => {
        const out = build((md) => {
            md.open('h1');
            md.text('Title');
            md.close();
            md.raw('```mermaid\nA --> B\n```');
            md.open('p');
            md.text('after');
            md.close();
        });
        expect(out).toEqual('# Title\n\n```mermaid\nA --> B\n```\n\nafter\n');
    });

    it('ignores null and undefined text values', () => {
        const out = build((md) => {
            md.open('p');
            md.text(undefined);
            md.text(null);
            md.text('x');
            md.close();
        });
        expect(out).toEqual('x\n');
    });
});
