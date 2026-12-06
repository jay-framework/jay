import { vi } from 'vitest';
import {
    ConstructContext,
    ReferencesManager,
    adoptText,
    adoptElement,
    adoptDynamicElement,
    STATIC,
} from '../../../lib';
import { hydrate, makeServerHTML } from './hydration-test-utils';

describe('adoptText', () => {
    interface ViewState {
        title: string;
    }

    // Test #1: adopts existing text node
    it('adopts existing text node — node identity preserved', () => {
        const { jayElement, root } = hydrate<ViewState>(
            '<h1 jay-coordinate="0">Hello World</h1>',
            { title: 'Hello World' },
            () => adoptText((vs: ViewState) => vs.title, '0'),
        );

        const h1 = root.querySelector('[jay-coordinate="0"]')!;
        const originalTextNode = h1.firstChild!;
        // Text node should be the same object (not recreated)
        expect(h1.firstChild).toBe(originalTextNode);
        expect(h1.textContent).toBe('Hello World');
        // Root element should be preserved
        expect(jayElement.dom).toBe(root);
    });

    // Test #2: updates text on ViewState change
    it('updates text on ViewState change', () => {
        const { jayElement, root } = hydrate<ViewState>(
            '<h1 jay-coordinate="0">Hello</h1>',
            { title: 'Hello' },
            () => adoptText((vs: ViewState) => vs.title, '0'),
        );

        jayElement.update({ title: 'Updated' });

        const h1 = root.querySelector('[jay-coordinate="0"]')!;
        expect(h1.textContent).toBe('Updated');
    });

    // Test #3: handles empty string — update to empty replaces server text
    it('handles empty string — update to empty replaces server text', () => {
        const { jayElement, root } = hydrate<ViewState>(
            '<h1 jay-coordinate="0">Initial</h1>',
            { title: 'Initial' },
            () => adoptText((vs: ViewState) => vs.title, '0'),
        );

        const h1 = root.querySelector('[jay-coordinate="0"]')!;
        // Update to empty string should clear the text
        jayElement.update({ title: '' });
        expect(h1.textContent).toBe('');
    });

    // Test #4: handles special characters
    it('handles special characters — no double escaping', () => {
        const { root } = hydrate<ViewState>(
            '<h1 jay-coordinate="0">&lt;script&gt;alert&lt;/script&gt;</h1>',
            { title: '<script>alert</script>' },
            () => adoptText((vs: ViewState) => vs.title, '0'),
        );

        const h1 = root.querySelector('[jay-coordinate="0"]')!;
        // textContent is the unescaped version (DOM handles entities)
        expect(h1.textContent).toBe('<script>alert</script>');
    });

    // Test #5: works with ref binding
    it('works with ref binding', async () => {
        const root = makeServerHTML('<div jay-coordinate="content">Some text</div>');
        const contentEl = root.querySelector('[jay-coordinate="content"]')!;

        const [refManager, [refContent]] = ReferencesManager.for({}, ['content'], [], [], []);
        const jayElement = ConstructContext.withHydrationRootContext(
            { title: 'Some text' },
            refManager,
            root,
            // A text element with a ref is wrapped in adoptElement (as the compiler emits it).
            () =>
                adoptElement(
                    'content',
                    {},
                    [adoptText((vs: ViewState) => vs.title, 'content')],
                    refContent(),
                ),
        );

        const refs = jayElement.refs as any;
        expect(refs.content).toBeDefined();
        // Use exec$ to verify the ref points to the correct element
        const result = await refs.content.exec$((el: HTMLElement) => el);
        expect(result).toBe(contentEl);
    });

    // Additional: skips-on-same-value optimization
    it('does not touch DOM when value unchanged', () => {
        const { jayElement, root } = hydrate<ViewState>(
            '<h1 jay-coordinate="0">Hello</h1>',
            { title: 'Hello' },
            () => adoptText((vs: ViewState) => vs.title, '0'),
        );

        const h1 = root.querySelector('[jay-coordinate="0"]')!;
        const textNode = h1.firstChild as Text;

        // Spy on textContent setter
        let setterCalled = false;
        const descriptor = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent')!;
        Object.defineProperty(textNode, 'textContent', {
            get: () => descriptor.get!.call(textNode),
            set: (val) => {
                setterCalled = true;
                descriptor.set!.call(textNode, val);
            },
            configurable: true,
        });

        jayElement.update({ title: 'Hello' }); // same value
        expect(setterCalled).toBe(false);

        jayElement.update({ title: 'Changed' }); // different value
        expect(setterCalled).toBe(true);

        // Cleanup
        Object.defineProperty(textNode, 'textContent', descriptor);
    });

    // Multiple adoptText calls in single hydration
    it('multiple adoptText calls in single hydration', () => {
        interface MultiVS {
            heading: string;
            subtitle: string;
        }

        const { jayElement, root } = hydrate<MultiVS>(
            '<div>' +
                '<h1 jay-coordinate="0">Title</h1>' +
                '<p jay-coordinate="1">Subtitle</p>' +
                '</div>',
            { heading: 'Title', subtitle: 'Subtitle' },
            () => {
                const a = adoptText((vs: MultiVS) => vs.heading, '0');
                const b = adoptText((vs: MultiVS) => vs.subtitle, '1');
                return {
                    dom: a.dom,
                    update: (vs: MultiVS) => {
                        a.update(vs);
                        b.update(vs);
                    },
                    mount: () => {
                        a.mount();
                        b.mount();
                    },
                    unmount: () => {
                        a.unmount();
                        b.unmount();
                    },
                };
            },
        );

        jayElement.update({ heading: 'New Title', subtitle: 'New Sub' });

        expect(root.querySelector('[jay-coordinate="0"]')!.textContent).toBe('New Title');
        expect(root.querySelector('[jay-coordinate="1"]')!.textContent).toBe('New Sub');
    });

    // Mixed content (text + element siblings): adoptText by text coordinate inside adoptDynamicElement.
    // SSR writes `<!--jc:P/tN-->` right before the text (DL#243).
    it('text coordinate — adopts the text after its coordinate comment', () => {
        interface MultiVS {
            count: number;
        }

        const { jayElement, root } = hydrate<MultiVS>(
            '<div jay-coordinate="0"><!--jc:0/t0-->Count: 5 <button>+</button></div>',
            { count: 5 },
            () =>
                adoptDynamicElement('0', {}, [
                    adoptText((vs: MultiVS) => `Count: ${vs.count} `, '0/t0'),
                    STATIC,
                ]),
        );

        const div = root.querySelector('[jay-coordinate="0"]')!;
        const textNode = div.childNodes[1];
        jayElement.update({ count: 10 });
        expect(div.innerHTML).toBe('<!--jc:0/t0-->Count: 10 <button>+</button>');
        expect(div.childNodes[1]).toBe(textNode);
    });

    it('text coordinate — text between two element siblings', () => {
        interface MultiVS {
            middle: string;
        }

        const { jayElement, root } = hydrate<MultiVS>(
            '<div jay-coordinate="0"><span>prefix</span><!--jc:0/t0--> middle <button>suffix</button></div>',
            { middle: 'middle' },
            () =>
                adoptDynamicElement('0', {}, [
                    STATIC,
                    adoptText((vs: MultiVS) => ` ${vs.middle} `, '0/t0'),
                    STATIC,
                ]),
        );

        jayElement.update({ middle: 'updated' });
        expect(root.querySelector('[jay-coordinate="0"]')!.innerHTML).toBe(
            '<span>prefix</span><!--jc:0/t0--> updated <button>suffix</button>',
        );
    });

    it('text coordinate — adopts text that rendered whitespace-only at SSR', () => {
        interface WsVS {
            a: string;
        }
        const { jayElement, root } = hydrate<WsVS>(
            '<div jay-coordinate="0"><!--jc:0/t0--> <b>x</b></div>',
            { a: '' },
            () =>
                adoptDynamicElement('0', {}, [adoptText((vs: WsVS) => `${vs.a} `, '0/t0'), STATIC]),
        );
        const div = root.querySelector('[jay-coordinate="0"]')!;
        const textNode = div.childNodes[1];
        jayElement.update({ a: 'filled' });
        expect(div.innerHTML).toBe('<!--jc:0/t0-->filled <b>x</b>');
        expect(div.childNodes[1]).toBe(textNode);
    });

    it('text coordinate — creates the text after the comment when SSR rendered an empty string', () => {
        interface TextVS {
            text: string;
        }
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { jayElement, root } = hydrate<TextVS>(
            '<div jay-coordinate="0"><!--jc:0/t0--><b>x</b></div>',
            { text: '' },
            () =>
                adoptDynamicElement('0', {}, [adoptText((vs: TextVS) => vs.text, '0/t0'), STATIC]),
        );
        jayElement.update({ text: 'filled' });
        expect(root.querySelector('[jay-coordinate="0"]')!.innerHTML).toBe(
            '<!--jc:0/t0-->filled<b>x</b>',
        );
        expect(warn).not.toHaveBeenCalled();
        warn.mockRestore();
    });

    // Hydration runs on the SSR ViewState: a DOM text that differs from the accessor's value is a
    // DOM mismatch — warn, and keep the text live.
    describe('DOM text mismatch', () => {
        interface TextVS {
            text: string;
        }

        it('creates the node silently when SSR rendered an empty string', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const { jayElement, root } = hydrate<TextVS>(
                '<p jay-coordinate="0"></p>',
                { text: '' },
                () => adoptText((vs: TextVS) => vs.text, '0'),
            );
            jayElement.update({ text: 'filled' });
            expect(root.querySelector('p')!.textContent).toBe('filled');
            expect(warn).not.toHaveBeenCalled();
            warn.mockRestore();
        });

        it('warns when the element form finds no text node for a non-empty value', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const { jayElement, root } = hydrate<TextVS>(
                '<p jay-coordinate="0"></p>',
                { text: 'expected' },
                () => adoptText((vs: TextVS) => vs.text, '0'),
            );
            expect(warn.mock.calls).toEqual([
                ['[jay hydration] adoptText: DOM text "" is not "expected" at "0"'],
            ]);
            jayElement.update({ text: 'still live' });
            expect(root.querySelector('p')!.textContent).toBe('still live');
            warn.mockRestore();
        });

        it('warns when the text coordinate finds text other than the SSR value', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            hydrate<TextVS>(
                '<div jay-coordinate="0"><!--jc:0/t0-->L0  tail<b>x</b></div>',
                { text: 'L0 ' },
                () =>
                    adoptDynamicElement('0', {}, [
                        adoptText((vs: TextVS) => vs.text, '0/t0'),
                        STATIC,
                    ]),
            );
            expect(warn.mock.calls).toEqual([
                ['[jay hydration] adoptText: DOM text "L0  tail" is not "L0 " at "0/t0"'],
            ]);
            warn.mockRestore();
        });

        it('warns when the text coordinate comment is missing', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            hydrate<TextVS>('<div jay-coordinate="0">x<b>x</b></div>', { text: 'x' }, () =>
                adoptDynamicElement('0', {}, [adoptText((vs: TextVS) => vs.text, '0/t0'), STATIC]),
            );
            expect(warn.mock.calls).toEqual([
                ['[jay hydration] coordinate comment "0/t0" not found in DOM'],
                [
                    '[jay hydration] adoptDynamicElement "0": 2 unclaimed DOM nodes for 1 STATIC entries',
                ],
            ]);
            warn.mockRestore();
        });
    });
});
