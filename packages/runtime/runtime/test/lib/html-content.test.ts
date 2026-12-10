import {
    element as e,
    dynamicHtml as dh,
    ConstructContext,
    ReferencesManager,
    htmlOf,
    markdownOf,
    type HtmlContent,
} from '../../lib';

/**
 * DL#261 — `html-content` values: a plain string or `{ html, markdown?, text? }`. HTML targets read
 * `htmlOf`, the markdown target reads `markdownOf`; `dh()` compares HTML strings, not values.
 */
describe('html-content', () => {
    describe('htmlOf / markdownOf', () => {
        it('reads a plain string as its HTML and its markdown', () => {
            expect(htmlOf('<p>hi</p>')).toBe('<p>hi</p>');
            expect(markdownOf('<p>hi</p>')).toBe('<p>hi</p>');
        });

        it('reads the html and markdown of an object value', () => {
            const v: HtmlContent = { html: '<h1>Hi</h1>', markdown: '# Hi' };
            expect(htmlOf(v)).toBe('<h1>Hi</h1>');
            expect(markdownOf(v)).toBe('# Hi');
        });

        it('falls back to the html when the markdown is missing', () => {
            expect(markdownOf({ html: '<b>x</b>' })).toBe('<b>x</b>');
        });

        it('reads null and undefined as empty', () => {
            expect(htmlOf(undefined)).toBe('');
            expect(markdownOf(null)).toBe('');
        });
    });

    describe('dh()', () => {
        interface VS {
            content: HtmlContent;
        }
        function mkElement(vs: VS) {
            const [refManager] = ReferencesManager.for({}, [], [], [], []);
            return ConstructContext.withRootContext(vs, refManager, () =>
                e('div', {}, [dh((vs: VS) => vs.content)]),
            );
        }

        it('renders a string value as innerHTML', () => {
            const el = mkElement({ content: '<b>bold</b>' });
            expect(el.dom.innerHTML).toBe('<b>bold</b>');
        });

        it('renders the html of an object value', () => {
            const el = mkElement({ content: { html: '<i>x</i>', markdown: '*x*' } });
            expect(el.dom.innerHTML).toBe('<i>x</i>');
        });

        it('does not reset innerHTML when a rebuilt object has the same html', () => {
            const el = mkElement({ content: { html: '<i>x</i>', markdown: '*x*' } });
            const child = el.dom.firstChild;
            el.update({ content: { html: '<i>x</i>', markdown: '*x* changed' } });
            expect(el.dom.firstChild).toBe(child);
        });

        it('updates innerHTML when the html changes', () => {
            const el = mkElement({ content: { html: '<i>x</i>' } });
            el.update({ content: '<u>y</u>' });
            expect(el.dom.innerHTML).toBe('<u>y</u>');
        });
    });
});
