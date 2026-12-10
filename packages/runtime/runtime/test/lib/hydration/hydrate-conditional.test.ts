import { vi } from 'vitest';
import {
    adoptText,
    adoptElement,
    adoptDynamicElement,
    STATIC,
    hydrateConditional,
    element as e,
    dynamicText as dt,
} from '../../../lib';
import { hydrate } from './hydration-test-utils';
import { mkMountProbe } from '../probe-element';

describe('hydrateConditional (if=true at SSR)', () => {
    interface ViewState {
        show: boolean;
        text: string;
    }

    const conditionalHTML =
        '<div jay-coordinate="container">' +
        '<span jay-coordinate="container/0">$TEXT</span>' +
        '</div>';

    function hydrateConditionalTest(text: string, show: boolean) {
        return hydrate<ViewState>(conditionalHTML.replace('$TEXT', text), { show, text }, () =>
            adoptDynamicElement<ViewState>('container', {}, [
                hydrateConditional(
                    (vs) => vs.show,
                    () => adoptText<ViewState>((vs) => vs.text, 'container/0'),
                    undefined,
                    'container/0',
                ),
            ]),
        );
    }

    // Test #16: adopts existing element when condition=true
    it('adopts existing element when condition=true — node identity preserved', () => {
        const { root } = hydrateConditionalTest('Visible', true);

        const span = root.querySelector('[jay-coordinate="container/0"]')!;
        expect(span).toBeTruthy();
        expect(span.textContent).toBe('Visible');
    });

    // Test #17: hides element when condition toggles to false
    it('hides element when condition toggles to false', () => {
        const { jayElement, root } = hydrateConditionalTest('Visible', true);
        const container = root.querySelector('[jay-coordinate="container"]')!;

        // Initially visible
        expect(container.querySelector('[jay-coordinate="container/0"]')).toBeTruthy();

        // Toggle to false
        jayElement.update({ show: false, text: 'Visible' });

        // Element should be removed from the container
        expect(container.querySelector('[jay-coordinate="container/0"]')).toBeNull();
    });

    // Test #18: shows element when condition toggles back to true
    it('shows element when condition toggles back to true — same node', () => {
        const { jayElement, root } = hydrateConditionalTest('Visible', true);
        const span = root.querySelector('[jay-coordinate="container/0"]')!;
        const container = root.querySelector('[jay-coordinate="container"]')!;

        // Toggle false then true
        jayElement.update({ show: false, text: 'Visible' });
        jayElement.update({ show: true, text: 'Visible' });

        // Same node reappears
        const reappeared = container.querySelector('[jay-coordinate="container/0"]')!;
        expect(reappeared).toBe(span);
    });

    // Test #19: dynamic content updates while visible
    it('dynamic content updates while visible', () => {
        const { jayElement, root } = hydrateConditionalTest('Initial', true);

        jayElement.update({ show: true, text: 'Updated' });

        const span = root.querySelector('[jay-coordinate="container/0"]')!;
        expect(span.textContent).toBe('Updated');
    });

    // Test #20: conditional with static siblings — position preserved
    it('conditional with static siblings — position preserved after toggle', () => {
        const { jayElement, root } = hydrate<ViewState>(
            '<div jay-coordinate="container">' +
                '<p>Before</p>' +
                '<span jay-coordinate="container/0">Conditional</span>' +
                '<p>After</p>' +
                '</div>',
            { show: true, text: 'Conditional' },
            () =>
                adoptDynamicElement<ViewState>('container', {}, [
                    STATIC,
                    hydrateConditional(
                        (vs) => vs.show,
                        () => adoptText<ViewState>((vs) => vs.text, 'container/0'),
                        undefined,
                        'container/0',
                    ),
                    STATIC,
                ]),
        );

        const container = root.querySelector('[jay-coordinate="container"]')!;

        // Toggle false then true
        jayElement.update({ show: false, text: 'Conditional' });
        jayElement.update({ show: true, text: 'Conditional' });

        // Verify order: Before, Conditional, After
        const children = Array.from(container.childNodes).filter(
            (n) => n.nodeType === Node.ELEMENT_NODE,
        );
        expect(children[0].textContent).toBe('Before');
        expect(children[1].textContent).toBe('Conditional');
        expect(children[2].textContent).toBe('After');
    });

    // Test #21: Kindergarten group starts empty (size=0) for if=false at SSR
    // Note: if=false at SSR uses regular conditional() — no hydrateConditional needed.
    // This test just verifies that the existing conditional() works in hydration mode.
    it('if=false at SSR — uses regular conditional, element created on first true', () => {
        interface CondVS {
            show: boolean;
        }

        const { root } = hydrate<CondVS>(
            '<div jay-coordinate="container"></div>',
            { show: false },
            () =>
                // For if=false at SSR, the compiled code would use the regular
                // adoptElement with no conditional children (since nothing was rendered).
                // When the condition becomes true, it needs full element creation.
                // This is handled by the compiler generating both adopt and create paths.
                adoptElement<CondVS>('container', {}),
        );

        const container = root.querySelector('[jay-coordinate="container"]')!;
        // Container starts empty (if=false)
        expect(container.children.length).toBe(0);
    });
});

describe('hydrateConditional with createFallback (if=false at SSR)', () => {
    interface ViewState {
        show: boolean;
        text: string;
    }

    // SSR rendered WITHOUT the conditional element (condition was false): its coordinate comment
    // marks the position (DL#243).
    const emptyContainerHTML = '<div jay-coordinate="container"><!--jc:container/0--></div>';

    function hydrateWithFallback(show: boolean, text: string) {
        return hydrate<ViewState>(emptyContainerHTML, { show, text }, () =>
            adoptDynamicElement<ViewState>('container', {}, [
                hydrateConditional(
                    (vs) => vs.show,
                    // Adopt callback — only called when condition is true
                    () => adoptText<ViewState>((vs) => vs.text, 'container/0'),
                    // Create callback — used when condition is false at SSR
                    () => e('span', {}, [dt((vs: ViewState) => vs.text)]),
                    'container/0',
                ),
            ]),
        );
    }

    it('false at SSR, still false at hydration — no adopt warnings', () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        hydrateWithFallback(false, 'Hello');

        const hydrateWarnings = warnSpy.mock.calls.filter(
            (call) => typeof call[0] === 'string' && call[0].includes('[jay hydration]'),
        );
        expect(hydrateWarnings).toEqual([]);
        warnSpy.mockRestore();
    });

    it('false at SSR, still false at hydration — element not created', () => {
        const { root } = hydrateWithFallback(false, 'Hello');
        const container = root.querySelector('[jay-coordinate="container"]')!;

        // No span created, only the comment anchor
        expect(container.querySelector('span')).toBeNull();
    });

    it('false at SSR, still false, then toggled true — element created via fallback', () => {
        const { jayElement, root } = hydrateWithFallback(false, 'Hello');
        const container = root.querySelector('[jay-coordinate="container"]')!;

        // Initially no span
        expect(container.querySelector('span')).toBeNull();

        // Toggle to true
        jayElement.update({ show: true, text: 'Hello' });

        // Element created
        const span = container.querySelector('span')!;
        expect(span).toBeTruthy();
        expect(span.textContent).toBe('Hello');
    });

    it('false at SSR, toggled true, then false — element removed', () => {
        const { jayElement, root } = hydrateWithFallback(false, 'Hello');
        const container = root.querySelector('[jay-coordinate="container"]')!;

        jayElement.update({ show: true, text: 'Hello' });
        expect(container.querySelector('span')).toBeTruthy();

        jayElement.update({ show: false, text: 'Hello' });
        expect(container.querySelector('span')).toBeNull();
    });

    it('false at SSR, toggled true→false→true — same element re-inserted', () => {
        const { jayElement, root } = hydrateWithFallback(false, 'Hello');
        const container = root.querySelector('[jay-coordinate="container"]')!;

        jayElement.update({ show: true, text: 'Hello' });
        const span = container.querySelector('span')!;

        jayElement.update({ show: false, text: 'Hello' });
        jayElement.update({ show: true, text: 'Hello' });

        // Same node re-inserted
        expect(container.querySelector('span')).toBe(span);
    });

    it('false at SSR, toggled true — dynamic content updates', () => {
        const { jayElement, root } = hydrateWithFallback(false, 'Initial');
        const container = root.querySelector('[jay-coordinate="container"]')!;

        jayElement.update({ show: true, text: 'Initial' });
        expect(container.querySelector('span')!.textContent).toBe('Initial');

        jayElement.update({ show: true, text: 'Updated' });
        expect(container.querySelector('span')!.textContent).toBe('Updated');
    });

    // Note: "false at SSR, true at hydration" tests removed — this scenario
    // doesn't happen in practice. The hydration ViewState always matches what
    // SSR used (it's serialized from the same render pass).
});

// Note: "true at SSR, false at hydration" shouldn't happen in practice —
// the hydration ViewState always matches what SSR used. The condition result
// at hydration tells hydrateConditional whether the element exists in DOM.

describe('hydrateConditional ordering — opposite toggles (exact 3a pattern)', () => {
    // Two conditionals that toggle in opposite directions + static button at end.
    // showA starts true, showB starts false. Toggle swaps them.
    interface ViewState {
        showA: boolean;
        showB: boolean;
    }

    // SSR: header, A visible (0/1), B absent (coordinate comment), button (0/3)
    const html =
        '<div jay-coordinate="container">' +
        '<p>Header</p>' +
        '<span jay-coordinate="container/1">A</span>' +
        '<!--jc:container/2-->' +
        '<button jay-coordinate="container/3">Toggle</button>' +
        '</div>';

    it('toggle A off + B on, then back — button stays at end', () => {
        const { jayElement, root } = hydrate<ViewState>(html, { showA: true, showB: false }, () =>
            adoptDynamicElement<ViewState>('container', {}, [
                STATIC,
                hydrateConditional(
                    (vs) => vs.showA,
                    () => adoptElement<ViewState>('container/1', {}),
                    () => e('span', {}, ['A']),
                    'container/1',
                ),
                hydrateConditional(
                    (vs) => vs.showB,
                    () => adoptElement<ViewState>('container/2', {}),
                    () => e('span', {}, ['B']),
                    'container/2',
                ),
                adoptElement<ViewState>('container/3', {}),
            ]),
        );

        const container = root.querySelector('[jay-coordinate="container"]')!;
        const getOrder = () =>
            Array.from(container.childNodes)
                .filter((n) => n.nodeType === Node.ELEMENT_NODE)
                .map((n) => n.textContent!);

        expect(getOrder()).toEqual(['Header', 'A', 'Toggle']);

        // First toggle: A off, B on (simultaneous)
        jayElement.update({ showA: false, showB: true });
        expect(getOrder()).toEqual(['Header', 'B', 'Toggle']);

        // Second toggle: A on, B off (back to initial)
        jayElement.update({ showA: true, showB: false });
        expect(getOrder()).toEqual(['Header', 'A', 'Toggle']);

        // Third toggle
        jayElement.update({ showA: false, showB: true });
        expect(getOrder()).toEqual(['Header', 'B', 'Toggle']);

        // Fourth toggle
        jayElement.update({ showA: true, showB: false });
        expect(getOrder()).toEqual(['Header', 'A', 'Toggle']);
    });
});

describe('hydrateConditional ordering — 3 conditionals, shared condition (exact 3a)', () => {
    // Exact reproduction of test 3a:
    // - 3 STATICs + an absent fast-phase conditional. Since DL#144 the compiler emits that one as a
    //   guarded spread; since DL#243 an absent one leaves a coordinate comment that the spread's
    //   STATIC fallback (`...(vs.fastHidden ? [adoptElement(...)] : [STATIC])`) owns.
    // - conditional A (interactiveVisible=true) at 0/4
    // - conditional B (interactiveHidden=false) at 0/5
    // - conditional C (interactiveVisible=true, same condition as A) at 0/6
    // - button at 0/7
    // Toggle swaps A+C off and B on, then back.
    interface ViewState {
        showAC: boolean;
        showB: boolean;
    }

    const html =
        '<div jay-coordinate="c">' +
        '<p>S1</p>' +
        '<p>S2</p>' +
        '<p>S3</p>' +
        '<!--jc:c/3-->' +
        '<span jay-coordinate="c/4">A</span>' +
        '<!--jc:c/5-->' +
        '<span jay-coordinate="c/6">C</span>' +
        '<button jay-coordinate="c/7">Toggle</button>' +
        '</div>';

    it('toggle off A+C on B, then back — C stays before button', () => {
        const { jayElement, root } = hydrate<ViewState>(html, { showAC: true, showB: false }, () =>
            adoptDynamicElement<ViewState>('c', {}, [
                STATIC,
                STATIC,
                STATIC,
                STATIC, // absent fast-phase conditional: guarded spread's STATIC owns its comment
                hydrateConditional(
                    (vs) => vs.showAC,
                    () => adoptElement<ViewState>('c/4', {}),
                    () => e('span', {}, ['A']),
                    'c/4',
                ),
                hydrateConditional(
                    (vs) => vs.showB,
                    () => adoptElement<ViewState>('c/5', {}),
                    () => e('span', {}, ['B']),
                    'c/5',
                ),
                hydrateConditional(
                    (vs) => vs.showAC,
                    () => adoptElement<ViewState>('c/6', {}),
                    () => e('span', {}, ['C']),
                    'c/6',
                ),
                adoptElement<ViewState>('c/7', {}),
            ]),
        );

        const container = root.querySelector('[jay-coordinate="c"]')!;
        const getOrder = () =>
            Array.from(container.childNodes)
                .filter((n) => n.nodeType === Node.ELEMENT_NODE)
                .map((n) => n.textContent!);

        expect(getOrder()).toEqual(['S1', 'S2', 'S3', 'A', 'C', 'Toggle']);

        // Toggle: A+C off, B on
        jayElement.update({ showAC: false, showB: true });
        expect(getOrder()).toEqual(['S1', 'S2', 'S3', 'B', 'Toggle']);

        // Toggle back: A+C on, B off
        jayElement.update({ showAC: true, showB: false });
        expect(getOrder()).toEqual(['S1', 'S2', 'S3', 'A', 'C', 'Toggle']);
    });
});

describe('hydrateConditional ordering — STATIC for missing element (3a pattern)', () => {
    // Reproduces test 3a: a STATIC slot corresponds to a fast-phase conditional
    // that was false at SSR — the element is NOT in the DOM; its coordinate comment
    // (DL#243) is, and the STATIC owns it, keeping Kindergarten indexing aligned.
    interface ViewState {
        show: boolean;
    }

    // SSR: h1, visible-span(0/1), button(0/3). Missing: hidden-span(0/2) is absent (comment).
    // The hydrate script has STATIC, conditional(true), STATIC-for-missing, button.
    const html =
        '<div jay-coordinate="container">' +
        '<p>Header</p>' +
        '<span jay-coordinate="container/1">Visible</span>' +
        '<!--jc:container/2-->' +
        '<button jay-coordinate="container/3">Toggle</button>' +
        '</div>';

    it('STATIC for absent element — toggle preserves order', () => {
        const { jayElement, root } = hydrate<ViewState>(html, { show: true }, () =>
            adoptDynamicElement<ViewState>('container', {}, [
                STATIC, // h1 — in DOM
                hydrateConditional(
                    (vs) => vs.show,
                    () => adoptElement<ViewState>('container/1', {}),
                    () => e('span', {}, ['Visible']),
                    'container/1',
                ),
                STATIC, // fast-phase element absent from DOM: owns its coordinate comment
                adoptElement<ViewState>('container/3', {}),
            ]),
        );

        const container = root.querySelector('[jay-coordinate="container"]')!;
        const getOrder = () =>
            Array.from(container.childNodes)
                .filter((n) => n.nodeType === Node.ELEMENT_NODE)
                .map((n) => n.textContent!);

        expect(getOrder()).toEqual(['Header', 'Visible', 'Toggle']);

        // Toggle off then on
        jayElement.update({ show: false });
        jayElement.update({ show: true });

        expect(getOrder()).toEqual(['Header', 'Visible', 'Toggle']);
    });
});

describe('hydrateConditional ordering — multiple conditionals with static siblings', () => {
    // Reproduces the 3a test case: multiple conditionals (some true, some false)
    // followed by a static button. After toggling, elements must maintain order.
    interface ViewState {
        showA: boolean;
        showB: boolean;
    }

    // SSR rendered: showA=true (0/1 present), showB=false (0/2 absent: comment), button at 0/3
    const html =
        '<div jay-coordinate="container">' +
        '<p>Header</p>' +
        '<span jay-coordinate="container/1">A</span>' +
        '<!--jc:container/2-->' +
        '<button jay-coordinate="container/3">Toggle</button>' +
        '</div>';

    function setup() {
        return hydrate<ViewState>(html, { showA: true, showB: false }, () =>
            adoptDynamicElement<ViewState>('container', {}, [
                STATIC,
                hydrateConditional(
                    (vs) => vs.showA,
                    () => adoptElement<ViewState>('container/1', {}),
                    () => e('span', {}, ['A']),
                    'container/1',
                ),
                hydrateConditional(
                    (vs) => vs.showB,
                    () => adoptElement<ViewState>('container/2', {}),
                    () => e('span', {}, ['B']),
                    'container/2',
                ),
                adoptElement<ViewState>('container/3', {}),
            ]),
        );
    }

    function getOrder(container: Element): string[] {
        return Array.from(container.childNodes)
            .filter((n) => n.nodeType === Node.ELEMENT_NODE)
            .map((n) => n.textContent!);
    }

    it('initial order is correct', () => {
        const { root } = setup();
        const container = root.querySelector('[jay-coordinate="container"]')!;
        expect(getOrder(container)).toEqual(['Header', 'A', 'Toggle']);
    });

    it('toggle A off, B on — B appears before button', () => {
        const { jayElement, root } = setup();
        const container = root.querySelector('[jay-coordinate="container"]')!;

        jayElement.update({ showA: false, showB: true });
        expect(getOrder(container)).toEqual(['Header', 'B', 'Toggle']);
    });

    it('toggle back A on, B off — A before button, order preserved', () => {
        const { jayElement, root } = setup();
        const container = root.querySelector('[jay-coordinate="container"]')!;

        jayElement.update({ showA: false, showB: true });
        jayElement.update({ showA: true, showB: false });
        expect(getOrder(container)).toEqual(['Header', 'A', 'Toggle']);
    });

    it('both visible — correct order A, B, Toggle', () => {
        const { jayElement, root } = setup();
        const container = root.querySelector('[jay-coordinate="container"]')!;

        jayElement.update({ showA: true, showB: true });
        expect(getOrder(container)).toEqual(['Header', 'A', 'B', 'Toggle']);
    });

    it('both hidden then both visible — order preserved', () => {
        const { jayElement, root } = setup();
        const container = root.querySelector('[jay-coordinate="container"]')!;

        jayElement.update({ showA: false, showB: false });
        expect(getOrder(container)).toEqual(['Header', 'Toggle']);

        jayElement.update({ showA: true, showB: true });
        expect(getOrder(container)).toEqual(['Header', 'A', 'B', 'Toggle']);
    });
});

describe('hydrateConditional ordering — static wrapper with nested dynamic content', () => {
    // Reproduces store-light products page bug: a parent has static wrapper
    // elements (header, section) containing deeply nested dynamic content
    // (adoptElement for refs, dynamic attrs). These wrappers are NOT STATIC
    // entries — they're adopted elements whose .dom is a nested descendant.
    // The Kindergarten must still count them as occupying direct child slots
    // so conditional insertion offsets are correct.
    interface ViewState {
        show: boolean;
        count: number;
    }

    // SSR: header (with nested dynamic span), section (static), conditional div
    const html =
        '<div jay-coordinate="container">' +
        '<header>' +
        '<span jay-coordinate="container/0/0">42</span>' +
        '</header>' +
        '<section>Static Content</section>' +
        '<div jay-coordinate="container/2">Conditional</div>' +
        '</div>';

    function setup(show: boolean) {
        return hydrate<ViewState>(html, { show, count: 42 }, () =>
            adoptDynamicElement<ViewState>('container', {}, [
                // Header is a static wrapper, but contains a dynamic descendant (count text)
                adoptText<ViewState>((vs) => String(vs.count), 'container/0/0'),
                STATIC, // section
                hydrateConditional(
                    (vs) => vs.show,
                    () => adoptElement<ViewState>('container/2', {}),
                    () => e('div', {}, ['Conditional']),
                    'container/2',
                ),
            ]),
        );
    }

    function getOrder(container: Element): string[] {
        return Array.from(container.childNodes)
            .filter((n) => n.nodeType === Node.ELEMENT_NODE)
            .map((n) => n.nodeName.toLowerCase());
    }

    it('initial order is correct with condition true', () => {
        const { root } = setup(true);
        const container = root.querySelector('[jay-coordinate="container"]')!;
        expect(getOrder(container)).toEqual(['header', 'section', 'div']);
    });

    it('toggle off then on — conditional reappears after section, not at beginning', () => {
        const { jayElement, root } = setup(true);
        const container = root.querySelector('[jay-coordinate="container"]')!;

        jayElement.update({ show: false, count: 42 });
        expect(getOrder(container)).toEqual(['header', 'section']);

        jayElement.update({ show: true, count: 42 });
        expect(getOrder(container)).toEqual(['header', 'section', 'div']);
    });

    it('condition false at SSR then toggled true — inserted at correct position', () => {
        const htmlNoConditional =
            '<div jay-coordinate="container">' +
            '<header>' +
            '<span jay-coordinate="container/0/0">42</span>' +
            '</header>' +
            '<section>Static Content</section>' +
            '<!--jc:container/2-->' +
            '</div>';

        const { jayElement, root } = hydrate<ViewState>(
            htmlNoConditional,
            { show: false, count: 42 },
            () =>
                adoptDynamicElement<ViewState>('container', {}, [
                    adoptText<ViewState>((vs) => String(vs.count), 'container/0/0'),
                    STATIC,
                    hydrateConditional(
                        (vs) => vs.show,
                        () => adoptElement<ViewState>('container/2', {}),
                        () => e('div', {}, ['Conditional']),
                        'container/2',
                    ),
                ]),
        );

        const container = root.querySelector('[jay-coordinate="container"]')!;
        expect(getOrder(container)).toEqual(['header', 'section']);

        jayElement.update({ show: true, count: 42 });
        expect(getOrder(container)).toEqual(['header', 'section', 'div']);
    });
});

// DL#242 — adoptDynamicElement pairs STATIC / adopted / text children with the DOM, skipping nodes
// owned by an `if` / `forEach` that rendered at SSR; dynamic text beside them is adopted positionally.
describe('adoptDynamicElement child alignment (DL#242)', () => {
    interface VS {
        a: boolean;
        b: boolean;
        label: string;
    }
    const container = (root: Element) => root.querySelector('[jay-coordinate="c"]')!;

    function twoConditionals(html: string, vs: VS) {
        return hydrate<VS>(html, vs, () =>
            adoptDynamicElement<VS>('c', {}, [
                hydrateConditional(
                    (vs) => vs.a,
                    () => adoptElement<VS>('c/0', {}),
                    () => e('i', {}, ['1']),
                    'c/0',
                ),
                adoptText<VS>((vs) => vs.label, 'c/t0'),
                hydrateConditional(
                    (vs) => vs.b,
                    () => adoptElement<VS>('c/2', {}),
                    () => e('b', {}, ['2']),
                    'c/2',
                ),
            ]),
        );
    }

    it('re-shows a conditional after the text it followed at SSR', () => {
        const html =
            '<div jay-coordinate="c"><i jay-coordinate="c/0">1</i><!--jc:c/t0-->mid<b jay-coordinate="c/2">2</b></div>';
        const { jayElement, root } = twoConditionals(html, { a: true, b: true, label: 'mid' });
        jayElement.update({ a: true, b: false, label: 'mid' });
        jayElement.update({ a: true, b: true, label: 'mid' });
        expect(container(root).innerHTML).toBe(
            '<i jay-coordinate="c/0">1</i><!--jc:c/t0-->mid<b jay-coordinate="c/2">2</b>',
        );
    });

    it('adopts dynamic text beside conditionals and updates it in place', () => {
        const html =
            '<div jay-coordinate="c"><i jay-coordinate="c/0">1</i><!--jc:c/t0-->mid<b jay-coordinate="c/2">2</b></div>';
        const { jayElement, root } = twoConditionals(html, { a: true, b: true, label: 'mid' });
        const textNode = container(root).childNodes[2];
        jayElement.update({ a: false, b: true, label: 'changed' });
        expect(container(root).innerHTML).toBe(
            '<!--jc:c/t0-->changed<b jay-coordinate="c/2">2</b>',
        );
        expect(container(root).childNodes[1]).toBe(textNode);
    });

    it('adopts the text when the conditional before it was false at SSR', () => {
        const html =
            '<div jay-coordinate="c"><!--jc:c/0--><!--jc:c/t0-->mid<b jay-coordinate="c/2">2</b></div>';
        const { jayElement, root } = twoConditionals(html, { a: false, b: true, label: 'mid' });
        jayElement.update({ a: true, b: true, label: 'next' });
        expect(container(root).innerHTML).toBe(
            '<i>1</i><!--jc:c/0--><!--jc:c/t0-->next<b jay-coordinate="c/2">2</b>',
        );
    });

    it('creates the text node when SSR rendered an empty string', () => {
        const html =
            '<div jay-coordinate="c"><i jay-coordinate="c/0">1</i><!--jc:c/t0--><b jay-coordinate="c/2">2</b></div>';
        const { jayElement, root } = twoConditionals(html, { a: true, b: true, label: '' });
        jayElement.update({ a: true, b: true, label: 'filled' });
        expect(container(root).innerHTML).toBe(
            '<i jay-coordinate="c/0">1</i><!--jc:c/t0-->filled<b jay-coordinate="c/2">2</b>',
        );
        jayElement.update({ a: true, b: false, label: 'filled' });
        jayElement.update({ a: true, b: true, label: 'filled' });
        expect(container(root).innerHTML).toBe(
            '<i jay-coordinate="c/0">1</i><!--jc:c/t0-->filled<b jay-coordinate="c/2">2</b>',
        );
    });
});

// DL#243 — a false-at-SSR conditional is found by its coordinate comment, which separates the texts
// around it (no merged text node) and anchors the element when it is shown.
describe('hydrateConditional — coordinate comment (DL#243)', () => {
    interface VS {
        show: boolean;
        label: string;
    }
    const container = (root: Element) => root.querySelector('[jay-coordinate="c"]')!;

    function setup(html: string, vs: VS) {
        return hydrate<VS>(html, vs, () =>
            adoptDynamicElement<VS>('c', {}, [
                adoptText<VS>((vs) => `${vs.label} `, 'c/t0'),
                hydrateConditional(
                    (vs) => vs.show,
                    () => adoptElement<VS>('c/0', {}),
                    () => e('em', {}, ['B']),
                    'c/0',
                ),
                STATIC,
            ]),
        );
    }

    it('keeps the text after the comment when the text before it updates', () => {
        const { jayElement, root } = setup(
            '<p jay-coordinate="c"><!--jc:c/t0-->L0 <!--jc:c/0--> tail</p>',
            {
                show: false,
                label: 'L0',
            },
        );
        jayElement.update({ show: false, label: 'L1' });
        expect(container(root).innerHTML).toBe('<!--jc:c/t0-->L1 <!--jc:c/0--> tail');
    });

    it('inserts the element before its comment, between the texts', () => {
        const { jayElement, root } = setup(
            '<p jay-coordinate="c"><!--jc:c/t0-->L0 <!--jc:c/0--> tail</p>',
            {
                show: false,
                label: 'L0',
            },
        );
        jayElement.update({ show: true, label: 'L0' });
        expect(container(root).innerHTML).toBe('<!--jc:c/t0-->L0 <em>B</em><!--jc:c/0--> tail');
        jayElement.update({ show: false, label: 'L0' });
        expect(container(root).innerHTML).toBe('<!--jc:c/t0-->L0 <!--jc:c/0--> tail');
    });

    it('warns when the coordinate comment is missing', () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        setup('<p jay-coordinate="c"><!--jc:c/t0-->L0  tail</p>', { show: false, label: 'L0' });
        // Without it the texts merged: the text claims the merged node, and the STATIC has no node.
        expect(warnSpy.mock.calls.map((call) => call[0])).toEqual([
            '[jay hydration] adoptText: DOM text "L0  tail" is not "L0 " at "c/t0"',
            '[jay hydration] coordinate comment "c/0" not found in DOM',
            '[jay hydration] adoptDynamicElement "c": 0 unclaimed DOM nodes for 1 STATIC entries',
        ]);
        warnSpy.mockRestore();
    });
});

/**
 * Bug: hydrateConditional mounts a child shown while the hydrated element is unmounted.
 * Found in: lib/hydrate.ts hydrateConditional show path always calls created.mount().
 * Expected: the child is not mounted until the hydrated element mounts. See Design Log #264.
 * Actual: the child is mounted when shown.
 */
describe('hydrateConditional mount propagation (DL#264)', () => {
    interface ViewState {
        show: boolean;
    }

    it('should not mount a child shown while the hydrated element is unmounted', () => {
        const probe = mkMountProbe();
        const { jayElement } = hydrate<ViewState>(
            '<div jay-coordinate="container"><!--jc:container/0--></div>',
            { show: false },
            () =>
                adoptDynamicElement<ViewState>('container', {}, [
                    hydrateConditional(
                        (vs) => vs.show,
                        () => adoptElement<ViewState>('container/0', {}, []),
                        () => e('span', {}, [probe.element()]),
                        'container/0',
                    ),
                ]),
        );
        jayElement.unmount();
        jayElement.update({ show: true });
        expect(probe.mounted).toBe(false);
        jayElement.mount();
        expect(probe.mounted).toBe(true);
    });
});
