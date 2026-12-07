import { MarkdownBuilder, renderMarkdownToStream } from '../lib';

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

// DL#257 "Streaming" — blocks are written when they close, not at the end.
describe('MarkdownBuilder streaming', () => {
    function streaming() {
        const chunks: string[] = [];
        return { chunks, md: new MarkdownBuilder((chunk) => chunks.push(chunk)) };
    }

    it('writes each block when it closes, through pass-through containers', () => {
        const { chunks, md } = streaming();
        md.open('main');
        md.open('section');
        md.open('h1');
        md.text('Title');
        md.close();
        expect(chunks).toEqual(['# Title']);
        md.open('p');
        md.text('Body');
        md.close();
        expect(chunks).toEqual(['# Title', '\n\nBody']);
        md.close();
        md.close();
        md.end();
        expect(chunks).toEqual(['# Title', '\n\nBody', '\n']);
    });

    it('buffers an atomic block (list) until its outermost close', () => {
        const { chunks, md } = streaming();
        md.open('ul');
        md.open('li');
        md.text('a');
        md.open('ol');
        md.open('li');
        md.text('b');
        md.close();
        md.close();
        md.close();
        expect(chunks).toEqual([]);
        md.close();
        expect(chunks).toEqual(['- a\n  1. b']);
    });

    it('writes an inline run as its paragraph when the next block opens', () => {
        const { chunks, md } = streaming();
        md.open('div');
        md.text('Hello ');
        md.open('strong');
        md.text('world');
        md.close();
        expect(chunks).toEqual([]);
        md.open('hr');
        expect(chunks).toEqual(['Hello **world**']);
        md.close();
        md.close();
        md.end();
        expect(chunks.join('')).toEqual('Hello **world**\n\n---\n');
    });

    it('writes a markdown block (html-content) immediately', () => {
        const { chunks, md } = streaming();
        md.open('main');
        md.raw('## From the CMS\n\nText.');
        expect(chunks).toEqual(['## From the CMS\n\nText.']);
    });

    it('waits for an async value, having written what came before', async () => {
        let resolve!: (v: string) => void;
        const later = new Promise<string>((r) => (resolve = r));
        const chunks: string[] = [];
        const done = renderMarkdownToStream(
            async (vs, md) => {
                md.open('h1');
                md.text(vs.title);
                md.close();
                const value = await vs.later;
                md.open('p');
                md.text(value);
                md.close();
            },
            { title: 'Now', later },
            (chunk) => chunks.push(chunk),
        );
        await Promise.resolve();
        expect(chunks).toEqual(['# Now']);
        resolve('Later');
        expect(await done).toBeUndefined();
        expect(chunks.join('')).toEqual('# Now\n\nLater\n');
    });

    it('appends a render error as the last block, after closing what is open', async () => {
        const chunks: string[] = [];
        const failure = new Error('stock service down');
        const error = await renderMarkdownToStream(
            async (_vs, md) => {
                md.open('main');
                md.open('ul');
                md.open('li');
                md.text('first');
                throw failure;
            },
            {},
            (chunk) => chunks.push(chunk),
        );
        expect(error).toEqual(failure);
        expect(chunks.join('')).toEqual('- first\n\n> **Error:** stock service down\n');
    });
});
