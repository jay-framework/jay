import {
    conditional,
    forEach,
    dynamicElement as de,
    element as e,
    dynamicText as dt,
} from '../../lib/element';
import { JSDOM } from 'jsdom';
import { JayElement, HTMLElementProxy, ReferencesManager } from '../../lib';
import { ConstructContext } from '../../lib';
import { mkMountProbe, mkSelfMountingProbe, MountProbe } from './probe-element';

const SOME_VALUE = 'some text in the element';
const ANOTHER_VALUE = 'another text value';
const VALUE_3 = 'value 3';

describe('conditional-element', () => {
    interface ViewState {
        text1: string;
        text2: string;
        condition: boolean;
    }

    describe('rendering', () => {
        function makeElement(data: ViewState): JayElement<ViewState, any> {
            let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
            return ConstructContext.withRootContext(data, refManager, () =>
                // noinspection DuplicatedCode
                de('div', {}, [
                    conditional(
                        (newViewState) => newViewState.condition,
                        () =>
                            e('div', { style: { cssText: 'color:red' }, id: 'text1' }, [
                                dt((data) => data.text1),
                            ]),
                    ),
                    conditional(
                        (newViewState) => !newViewState.condition,
                        () =>
                            e('div', { style: { cssText: 'color:green' }, id: 'text2' }, [
                                dt((data) => data.text2),
                            ]),
                    ),
                ]),
            );
        }

        it('should render first text if condition is true', () => {
            let jayElement = makeElement({
                text1: SOME_VALUE,
                condition: true,
                text2: ANOTHER_VALUE,
            });
            expect(jayElement.dom.querySelector('#text1')).toHaveTextContent(SOME_VALUE);
            expect(jayElement.dom.querySelector('#text2')).toBeNull();
        });

        it('should render first text if condition is true', () => {
            let jayElement = makeElement({
                text1: SOME_VALUE,
                condition: false,
                text2: ANOTHER_VALUE,
            });
            expect(jayElement.dom.querySelector('#text1')).toBeNull();
            expect(jayElement.dom.querySelector('#text2')).toHaveTextContent(ANOTHER_VALUE);
        });

        it('should update condition to false', () => {
            let jayElement = makeElement({
                text1: SOME_VALUE,
                condition: true,
                text2: ANOTHER_VALUE,
            });
            jayElement.update({ text1: SOME_VALUE, condition: false, text2: ANOTHER_VALUE });
            expect(jayElement.dom.querySelector('#text1')).toBeNull();
            expect(jayElement.dom.querySelector('#text2')).toHaveTextContent(ANOTHER_VALUE);
        });

        it('should update condition to false and update text', () => {
            let jayElement = makeElement({
                text1: SOME_VALUE,
                condition: true,
                text2: ANOTHER_VALUE,
            });
            jayElement.update({ text1: SOME_VALUE, condition: false, text2: VALUE_3 });
            expect(jayElement.dom.querySelector('#text1')).toBeNull();
            expect(jayElement.dom.querySelector('#text2')).toHaveTextContent(VALUE_3);
        });
    });

    describe('references and events', () => {
        interface ConditionalRefs {
            text1: HTMLElementProxy<ViewState, HTMLElement>;
            text2: HTMLElementProxy<ViewState, HTMLElement>;
        }
        interface ConditionalElement extends JayElement<ViewState, ConditionalRefs> {}

        function makeElement(data: ViewState): ConditionalElement {
            let [refManager, [text1, text2]] = ReferencesManager.for(
                {},
                ['text1', 'text2'],
                [],
                [],
                [],
            );
            return ConstructContext.withRootContext(data, refManager, () => {
                // noinspection DuplicatedCode
                return de('div', {}, [
                    conditional(
                        (newViewState) => newViewState.condition,
                        () =>
                            e(
                                'div',
                                { style: { cssText: 'color:red' } },
                                [dt((data) => data.text1)],
                                text1(),
                            ),
                    ),
                    conditional(
                        (newViewState) => !newViewState.condition,
                        () =>
                            e(
                                'div',
                                { style: { cssText: 'color:green' } },
                                [dt((data) => data.text2)],
                                text2(),
                            ),
                    ),
                ]);
            }) as ConditionalElement;
        }

        it('should have references to elements under conditional', () => {
            let jayElement = makeElement({
                text1: SOME_VALUE,
                condition: true,
                text2: ANOTHER_VALUE,
            });
            expect(jayElement.refs.text1).toBeDefined();
            expect(jayElement.refs.text2).toBeDefined();
        });

        it('should register and invoke events', () => {
            let jayElement = makeElement({
                text1: SOME_VALUE,
                condition: true,
                text2: ANOTHER_VALUE,
            });
            let mockCallback = vi.fn();
            jayElement.refs.text1.onclick(mockCallback);
            jayElement.refs.text1.exec$((elem) => elem.click());
            expect(mockCallback.mock.calls.length).toBe(1);
        });
    });

    describe('using the same reference under different branches', () => {
        interface ConditionalRefs {
            button1: HTMLElementProxy<ViewState, HTMLElement>;
        }
        interface ConditionalElement extends JayElement<ViewState, ConditionalRefs> {}

        function makeElement(data: ViewState): ConditionalElement {
            let [refManager, [button1]] = ReferencesManager.for({}, ['button1'], [], [], []);
            return ConstructContext.withRootContext(data, refManager, () => {
                // noinspection DuplicatedCode
                return de('div', {}, [
                    conditional(
                        (newViewState) => newViewState.condition,
                        () =>
                            e(
                                'button',
                                { id: 'button' },
                                [dt((data) => `true: ${data.text1}`)],
                                button1(),
                            ),
                    ),
                    conditional(
                        (newViewState) => !newViewState.condition,
                        () =>
                            e(
                                'button',
                                { id: 'button' },
                                [dt((data) => `false: ${data.text2}`)],
                                button1(),
                            ),
                    ),
                ]);
            }) as ConditionalElement;
        }

        it('should register and invoke events on the ref for both variants (condition === true or false)', () => {
            const mockCallback = vi.fn();
            const jayElement = makeElement({
                text1: SOME_VALUE,
                condition: true,
                text2: ANOTHER_VALUE,
            });
            jayElement.refs.button1.onclick(mockCallback);

            // true variant
            expect(jayElement.dom.querySelector('#button')).toHaveTextContent(
                `true: ${SOME_VALUE}`,
            );
            jayElement.refs.button1.exec$((elem) => elem.click());
            jayElement.refs.button1.exec$((elem) => {
                expect(elem).toHaveTextContent(`true: ${SOME_VALUE}`);
            });
            expect(mockCallback.mock.calls.length).toBe(1);

            // false variant
            jayElement.update({
                text1: SOME_VALUE,
                condition: false,
                text2: ANOTHER_VALUE,
            });

            expect(jayElement.dom.querySelector('#button')).toHaveTextContent(
                `false: ${ANOTHER_VALUE}`,
            );
            jayElement.refs.button1.exec$((elem) => {
                expect(elem).toHaveTextContent(`false: ${ANOTHER_VALUE}`);
            });
            jayElement.refs.button1.exec$((elem) => elem.click());
            expect(mockCallback.mock.calls.length).toBe(2);

            // true variant again
            jayElement.update({
                text1: SOME_VALUE,
                condition: true,
                text2: ANOTHER_VALUE,
            });

            expect(jayElement.dom.querySelector('#button')).toHaveTextContent(
                `true: ${SOME_VALUE}`,
            );
            jayElement.refs.button1.exec$((elem) => {
                expect(elem).toHaveTextContent(`true: ${SOME_VALUE}`);
            });
            jayElement.refs.button1.exec$((elem) => elem.click());
            expect(mockCallback.mock.calls.length).toBe(3);
        });
    });

    describe('ordering — multiple conditionals with static sibling at end', () => {
        // Reproduces the 3a hydration bug: 3 conditionals (A, B, C) where A and C
        // share a condition, followed by a static button. Toggle swaps A+C and B.
        interface VS {
            showAC: boolean;
        }

        function makeElement(data: VS) {
            let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
            return ConstructContext.withRootContext(data, refManager, () =>
                de('div', {}, [
                    conditional(
                        (vs) => vs.showAC,
                        () => e('span', { id: 'a' }, ['A']),
                    ),
                    conditional(
                        (vs) => !vs.showAC,
                        () => e('span', { id: 'b' }, ['B']),
                    ),
                    conditional(
                        (vs) => vs.showAC,
                        () => e('span', { id: 'c' }, ['C']),
                    ),
                    e('button', { id: 'btn' }, ['Toggle']),
                ]),
            );
        }

        function getOrder(jayElement: JayElement<VS, any>): string[] {
            return Array.from(jayElement.dom.childNodes)
                .filter((n) => n.nodeType === 1)
                .map((n) => (n as Element).textContent!);
        }

        it('initial order with showAC=true', () => {
            const el = makeElement({ showAC: true });
            expect(getOrder(el)).toEqual(['A', 'C', 'Toggle']);
        });

        it('toggle off then on — button stays at end', () => {
            const el = makeElement({ showAC: true });
            el.update({ showAC: false });
            expect(getOrder(el)).toEqual(['B', 'Toggle']);

            el.update({ showAC: true });
            expect(getOrder(el)).toEqual(['A', 'C', 'Toggle']);
        });

        it('multiple toggles — order always preserved', () => {
            const el = makeElement({ showAC: true });
            for (let i = 0; i < 3; i++) {
                el.update({ showAC: false });
                expect(getOrder(el)).toEqual(['B', 'Toggle']);
                el.update({ showAC: true });
                expect(getOrder(el)).toEqual(['A', 'C', 'Toggle']);
            }
        });
    });

    // those tests do not work, yet they should check that a conditional does not update the dom when not needed
    // when updating the dom, using the call to ensureNode, we loss focus on the input. this test is intended to validate
    // we preserve the focus on the input
    describe.skip('preserve input focus under conditional', () => {
        interface ConditionalViewState {
            condition: boolean;
        }
        interface ConditionalRefs {
            input1: HTMLInputElement;
        }
        interface ConditionalElement extends JayElement<ConditionalViewState, ConditionalRefs> {}

        let blurCount = 0;
        let focusCount = 0;
        function makeElement(data: ConditionalViewState): ConditionalElement {
            const dom = new JSDOM(`<!DOCTYPE html><body></body>`);

            blurCount = 0;
            focusCount = 0;
            let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
            let element = ConstructContext.withRootContext(data, refManager, () =>
                // noinspection DuplicatedCode
                de('div', {}, [
                    conditional(
                        (newViewState) => newViewState.condition,
                        () => e('input', { ref: 'input1', id: 'input1' }, []),
                    ),
                ]),
            ) as ConditionalElement;
            dom.window.document.querySelector('body')!.appendChild(element.dom);
            element.refs.input1.onblur = () => {
                console.log('blur');
                blurCount += 1;
            };
            element.refs.input1.onfocus = () => {
                console.log('focus');
                focusCount += 1;
            };

            return element;
        }

        it('should render the input', () => {
            let jayElement = makeElement({ condition: true });
            expect(jayElement.dom.querySelector('#input1')).toBeDefined();
        });

        it('should accept focus and blur', () => {
            let jayElement = makeElement({ condition: true });
            jayElement.refs.input1.focus();
            expect(focusCount).toBe(1);
            expect(blurCount).toBe(0);

            jayElement.refs.input1.blur();
            expect(focusCount).toBe(1);
            expect(blurCount).toBe(1);
        });

        it('conditional update should not trigger blur', () => {
            let jayElement = makeElement({ condition: true });
            jayElement.refs.input1.focus();
            expect(focusCount).toBe(1);
            expect(blurCount).toBe(0);

            jayElement.update({ condition: true });
            expect(focusCount).toBe(1);
            expect(blurCount).toBe(1);
        });
    });
});

/**
 * Bug: a conditional never forwards mount/unmount to its child, and mounts a child shown while
 *   the enclosing element is unmounted.
 * Found in: lib/element.ts mkUpdateCondition returns `mount`/`unmount` while still noopMount
 *   (reassigned later in update); dynamicElementNS drops noopMount children; show always mounts.
 * Expected: the child follows the enclosing element's mount state. See Design Log #264.
 * Actual: the child stays mounted on unmount, and is mounted when shown while unmounted.
 */
describe('conditional mount propagation (DL#264)', () => {
    interface ShowViewState {
        show: boolean;
    }

    function makeShow(data: ShowViewState, probe: MountProbe) {
        let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
        return ConstructContext.withRootContext(data, refManager, () =>
            de('div', {}, [conditional((vs: ShowViewState) => vs.show, probe.element)]),
        );
    }

    it('should unmount and re-mount a visible child with the enclosing element', () => {
        const probe = mkMountProbe();
        const jayElement = makeShow({ show: true }, probe);
        jayElement.unmount();
        expect(probe.mounted).toBe(false);
        jayElement.mount();
        expect(probe.mounted).toBe(true);
    });

    /**
     * Bug guard (DL#264 review B1): gating unmount on hide while unmounted would leave a
     * self-mounted childComp running while hidden.
     * Expected: a child shown and then hidden while the enclosing element is unmounted ends unmounted.
     */
    it('should unmount a self-mounting child shown and hidden while the enclosing element is unmounted', () => {
        const probe = mkSelfMountingProbe();
        const jayElement = makeShow({ show: false }, probe);
        jayElement.unmount();
        jayElement.update({ show: true });
        expect(probe.mounted).toBe(true);
        jayElement.update({ show: false });
        expect(probe.mounted).toBe(false);
    });

    it('should not mount a child shown while the enclosing element is unmounted', () => {
        const probe = mkMountProbe();
        const jayElement = makeShow({ show: false }, probe);
        jayElement.unmount();
        jayElement.update({ show: true });
        expect(probe.mounted).toBe(false);
        jayElement.mount();
        expect(probe.mounted).toBe(true);
    });

    /**
     * Bug: a subtree built while an ancestor is unmounted mounts its own nested descendants.
     * Found in: lib/element.ts a forEach inside a conditional branch first shown while the root is
     *   unmounted mounts its items at construction. See Design Log #264 (TL;DR 4, Q4).
     * Expected: the nested item is not mounted until the root mounts, then mounted exactly once.
     * Actual: the nested item is mounted when the branch is shown.
     * Also discriminates the Design's `isMounted` start value: it is red if it starts `true`.
     */
    it('should not mount a nested forEach item of a child shown while the enclosing element is unmounted', () => {
        interface NestedViewState {
            show: boolean;
            rows: { id: string }[];
        }
        const probes = new Map<string, MountProbe>();
        let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
        const jayElement = ConstructContext.withRootContext(
            { show: false, rows: [{ id: 'a' }] } as NestedViewState,
            refManager,
            () =>
                de('div', {}, [
                    conditional(
                        (vs: NestedViewState) => vs.show,
                        () =>
                            de('ul', {}, [
                                forEach(
                                    (vs: NestedViewState) => vs.rows,
                                    (row: { id: string }) => {
                                        const probe = mkMountProbe();
                                        probes.set(row.id, probe);
                                        return e('li', {}, [probe.element()]);
                                    },
                                    'id',
                                ),
                            ]),
                    ),
                ]),
        );
        jayElement.unmount();
        jayElement.update({ show: true, rows: [{ id: 'a' }] });
        expect(probes.get('a').mountCount).toBe(0);
        jayElement.mount();
        expect(probes.get('a').mountCount).toBe(1);
    });
});
