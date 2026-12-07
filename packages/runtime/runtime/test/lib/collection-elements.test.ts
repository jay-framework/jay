import {
    forEach,
    conditional,
    dynamicElement as de,
    element as e,
    dynamicText as dt,
} from '../../lib/element';
import { mkMountProbe, mkSelfMountingProbe, MountProbe } from './probe-element';
import { JayElement, HTMLElementCollectionProxy, ReferencesManager } from '../../lib';
import { ConstructContext } from '../../lib';

const item1 = { name: 'name 1', id: 'id-1', key: '1' };
const item2 = { name: 'name 2', id: 'id-2', key: '2' };
const item2_1 = { name: 'name 2_1', id: 'id-2', key: '2' };
const item3 = { name: 'name 3', id: 'id-3', key: '3' };
const item4 = { name: 'name 4', id: 'id-4', key: '4' };
const item5 = { name: 'name 5', id: 'id-5', key: '5' };

describe('collection-element', () => {
    interface Item {
        name: string;
        id: string;
    }

    interface ViewState {
        items: Array<Item>;
    }

    describe('rendering', () => {
        function makeElement(data: ViewState): JayElement<ViewState, any> {
            let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
            return ConstructContext.withRootContext(data, refManager, () =>
                // noinspection DuplicatedCode
                de('div', {}, [
                    forEach(
                        (newViewState) => newViewState.items,
                        (item: Item) => {
                            return e('div', { class: 'item', id: item.id }, [
                                dt((item) => item.name),
                            ]);
                        },
                        'id',
                    ),
                ]),
            );
        }

        it('should render empty collection', () => {
            let jayElement = makeElement({ items: [] });
            expect(jayElement.dom.querySelector('.item')).toBeNull();
        });

        it('should render empty data', () => {
            // @ts-ignore
            let jayElement = makeElement({});
            expect(jayElement.dom.querySelector('.item')).toBeNull();
        });

        it('should render collection of items', () => {
            let jayElement = makeElement({ items: [item1, item2, item3] });
            expect(jayElement.dom.querySelectorAll('.item')).toHaveLength(3);
            expect(jayElement.dom.querySelector('#' + item1.id)).toHaveTextContent(item1.name);
            expect(jayElement.dom.querySelector('#' + item2.id)).toHaveTextContent(item2.name);
            expect(jayElement.dom.querySelector('#' + item3.id)).toHaveTextContent(item3.name);
            expect(jayElement.dom.children[0]).toHaveTextContent(item1.name);
            expect(jayElement.dom.children[1]).toHaveTextContent(item2.name);
            expect(jayElement.dom.children[2]).toHaveTextContent(item3.name);
        });

        it('should update items of the collection', () => {
            let jayElement = makeElement({ items: [item1, item2, item3] });
            jayElement.update({ items: [item5, item3, item4, item2, item1] });
            expect(jayElement.dom.querySelectorAll('.item')).toHaveLength(5);
            expect(jayElement.dom.querySelector('#' + item1.id)).toHaveTextContent(item1.name);
            expect(jayElement.dom.querySelector('#' + item2.id)).toHaveTextContent(item2.name);
            expect(jayElement.dom.querySelector('#' + item3.id)).toHaveTextContent(item3.name);
            expect(jayElement.dom.querySelector('#' + item4.id)).toHaveTextContent(item4.name);
            expect(jayElement.dom.querySelector('#' + item5.id)).toHaveTextContent(item5.name);
            expect(jayElement.dom.children[0]).toHaveTextContent(item5.name);
            expect(jayElement.dom.children[1]).toHaveTextContent(item3.name);
            expect(jayElement.dom.children[2]).toHaveTextContent(item4.name);
            expect(jayElement.dom.children[3]).toHaveTextContent(item2.name);
            expect(jayElement.dom.children[4]).toHaveTextContent(item1.name);
        });

        it('should support multiple updates', () => {
            let jayElement = makeElement({ items: [item1, item2, item3] });
            jayElement.update({ items: [item5, item3, item4, item2, item1] });
            jayElement.update({ items: [item3, item4, item2, item1] });
            jayElement.update({ items: [item3, item4, item2, item5, item1] });
            jayElement.update({ items: [item3, item2, item5, item4, item1] });
            jayElement.update({ items: [item3, item2, item5, item4] });
            jayElement.update({ items: [item1, item3, item2, item5, item4] });
            expect(jayElement.dom.querySelectorAll('.item')).toHaveLength(5);
            expect(jayElement.dom.querySelector('#' + item1.id)).toHaveTextContent(item1.name);
            expect(jayElement.dom.querySelector('#' + item2.id)).toHaveTextContent(item2.name);
            expect(jayElement.dom.querySelector('#' + item3.id)).toHaveTextContent(item3.name);
            expect(jayElement.dom.querySelector('#' + item4.id)).toHaveTextContent(item4.name);
            expect(jayElement.dom.querySelector('#' + item5.id)).toHaveTextContent(item5.name);
            expect(jayElement.dom.children[0]).toHaveTextContent(item1.name);
            expect(jayElement.dom.children[1]).toHaveTextContent(item3.name);
            expect(jayElement.dom.children[2]).toHaveTextContent(item2.name);
            expect(jayElement.dom.children[3]).toHaveTextContent(item5.name);
            expect(jayElement.dom.children[4]).toHaveTextContent(item4.name);
        });

        it('should update item content', () => {
            let jayElement = makeElement({ items: [item1, item2, item3] });
            jayElement.update({ items: [item1, item2_1, item3] });
            expect(jayElement.dom.querySelectorAll('.item')).toHaveLength(3);
            expect(jayElement.dom.querySelector('#' + item1.id)).toHaveTextContent(item1.name);
            expect(jayElement.dom.querySelector('#' + item2.id)).toHaveTextContent(item2_1.name);
            expect(jayElement.dom.querySelector('#' + item3.id)).toHaveTextContent(item3.name);
            expect(jayElement.dom.children[0]).toHaveTextContent(item1.name);
            expect(jayElement.dom.children[1]).toHaveTextContent(item2_1.name);
            expect(jayElement.dom.children[2]).toHaveTextContent(item3.name);
        });
    });

    describe('immutable collection items', () => {
        function makeElement(data: ViewState): [JayElement<ViewState, any>, Set<string>] {
            let renderedItemNames = new Set<string>();
            let nameGetter = (item) => {
                renderedItemNames.add(item.name);
                return item.name;
            };
            let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
            return [
                ConstructContext.withRootContext(data, refManager, () =>
                    // noinspection DuplicatedCode
                    de('div', {}, [
                        forEach(
                            (newViewState) => newViewState.items,
                            (item: Item) => {
                                return e('div', {}, [dt(nameGetter)]);
                            },
                            'id',
                        ),
                    ]),
                ),
                renderedItemNames,
            ];
        }

        it('should not re-render the array if it is the same array (assuming immutable array), even if the array content has changed', () => {
            let items = [item1, item2, item3];
            let [jayElement, renderedItemNames] = makeElement({ items });
            renderedItemNames.clear();
            items[1] = item2_1;
            jayElement.update({ items });

            expect(renderedItemNames).toEqual(new Set([]));
        });

        it('should re-render the array if it is a new array (assuming immutable array)', () => {
            let items = [item1, item2, item3];
            let [jayElement, renderedItemNames] = makeElement({ items });
            renderedItemNames.clear();
            items = [item1, item2_1, item3];
            jayElement.update({ items });

            expect(renderedItemNames).toEqual(new Set([item2_1.name]));
        });

        it('should re-render new immutable objects in array, not rendering un-replaced objects', () => {
            let [jayElement, renderedItemNames] = makeElement({ items: [item1, item2, item3] });
            renderedItemNames.clear();
            jayElement.update({ items: [item1, item2_1, item3] });

            expect(renderedItemNames).toEqual(new Set([item2_1.name]));
        });
    });

    describe('references and events', () => {
        interface TodoListRefs {
            done: HTMLElementCollectionProxy<Item, HTMLButtonElement>;
        }
        interface TodoListElement extends JayElement<ViewState, TodoListRefs> {}

        function makeElement(data: ViewState, trackBy: string = 'id'): TodoListElement {
            let [refManager, [ref]] = ReferencesManager.for({}, [], ['done'], [], []);
            return ConstructContext.withRootContext(data, refManager, () => {
                // noinspection DuplicatedCode
                return de('div', {}, [
                    forEach(
                        (newViewState) => newViewState.items,
                        (item: Item) => {
                            return e('div', { class: 'item', id: item.id }, [
                                dt((item) => item.name),
                                e('button', {}, ['done'], ref()),
                            ]);
                        },
                        trackBy,
                    ),
                ]);
            }) as TodoListElement;
        }

        it('should have dynamic reference to the 3 done buttons', () => {
            let todoListElement = makeElement({ items: [item1, item2, item3] });
            let count = 0;
            todoListElement.refs.done.map((el) => (count += 1));
            expect(count).toBe(3);
        });

        it('should register and invoke event on a button', () => {
            let todoListElement = makeElement({ items: [item1, item2, item3] });
            let eventCount = 0;
            let savedItem = undefined;
            todoListElement.refs.done.onclick((event) => {
                eventCount += 1;
                savedItem = event.viewState;
            });
            todoListElement.refs.done.find((item) => item === item2).exec$((el) => el.click());
            expect(savedItem).toBe(item2);
            expect(eventCount).toBe(1);
        });

        it('should have the view state and dynamic coordinate "id-2/done" as event parameters', () => {
            let todoListElement = makeElement({ items: [item1, item2, item3] });
            let fn = vi.fn();
            todoListElement.refs.done.onclick(fn);
            todoListElement.refs.done.find((item) => item === item2).exec$((el) => el.click());
            expect(fn.mock.calls[0][0].viewState).toBe(item2);
            expect(fn.mock.calls[0][0].coordinate).toEqual(['id-2', 'done']);
        });

        it('should support any trackBy attribute', () => {
            let todoListElement = makeElement({ items: [item1, item2, item3] }, 'key');
            let fn = vi.fn();
            todoListElement.refs.done.onclick(fn);
            todoListElement.refs.done.find((item) => item === item2).exec$((el) => el.click());
            expect(fn.mock.calls[0][0].viewState).toBe(item2);
            expect(fn.mock.calls[0][0].coordinate).toEqual(['2', 'done']);
        });

        it('should remove a todo item on click on the done button', () => {
            let todoListElement = makeElement({ items: [item1, item2, item3] });
            todoListElement.refs.done.onclick((event) => {
                todoListElement.update({ items: [item1, item3] });
            });
            todoListElement.refs.done.find((item) => item === item2).exec$((el) => el.click());
            let count = 0;
            todoListElement.refs.done.map((el) => (count += 1));
            expect(count).toBe(2);
        });

        it('should add an item to the ref on update', () => {
            let todoListElement = makeElement({ items: [item1, item2, item3] });
            todoListElement.update({ items: [item1, item3, item2, item4] });
            let count = 0;
            todoListElement.refs.done.map((el) => (count += 1));
            expect(count).toBe(4);
        });
    });

    describe('collection in collection', () => {
        interface CinCCell {
            name: string;
            id: string;
        }

        interface CinCLine {
            cells: CinCCell[];
            id: string;
        }

        interface CinCViewState {
            lines: Array<CinCLine>;
        }

        function makeElement(data: CinCViewState): JayElement<CinCViewState, any> {
            let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
            return ConstructContext.withRootContext(data, refManager, () =>
                // noinspection DuplicatedCode
                de('table', {}, [
                    forEach(
                        (newViewState: CinCViewState) => newViewState.lines,
                        (line: CinCLine) =>
                            de('tr', {}, [
                                forEach(
                                    (item: CinCLine) => item.cells,
                                    (child: CinCCell) => {
                                        return e('td', { id: child.id }, [
                                            dt((child) => child.name),
                                        ]);
                                    },
                                    'id',
                                ),
                            ]),
                        'id',
                    ),
                ]),
            );
        }

        it('should render basic table', () => {
            let jayElement = makeElement({
                lines: [
                    {
                        id: 'a',
                        cells: [
                            { id: 'a1', name: 'abc' },
                            { id: 'a2', name: 'def' },
                        ],
                    },
                    {
                        id: 'b',
                        cells: [
                            { id: 'b1', name: 'ghi' },
                            { id: 'b2', name: 'jkl' },
                        ],
                    },
                ],
            });
            let tableCells = jayElement.dom.querySelectorAll('td');
            expect(tableCells).toHaveLength(4);
            expect(tableCells[0]).toHaveTextContent('abc');
            expect(tableCells[1]).toHaveTextContent('def');
            expect(tableCells[2]).toHaveTextContent('ghi');
            expect(tableCells[3]).toHaveTextContent('jkl');
        });

        it('should update basic table', () => {
            let jayElement = makeElement({
                lines: [
                    {
                        id: 'a',
                        cells: [
                            { id: 'a1', name: 'abc' },
                            { id: 'a2', name: 'def' },
                        ],
                    },
                    {
                        id: 'b',
                        cells: [
                            { id: 'b1', name: 'ghi' },
                            { id: 'b2', name: 'jkl' },
                        ],
                    },
                ],
            });
            jayElement.update({
                lines: [
                    {
                        id: 'a',
                        cells: [
                            { id: 'a1', name: '123' },
                            { id: 'a2', name: '456' },
                        ],
                    },
                    {
                        id: 'b',
                        cells: [
                            { id: 'b1', name: '789' },
                            { id: 'b2', name: '101' },
                        ],
                    },
                ],
            });
            let tableCells = jayElement.dom.querySelectorAll('td');
            expect(tableCells).toHaveLength(4);
            expect(tableCells[0]).toHaveTextContent('123');
            expect(tableCells[1]).toHaveTextContent('456');
            expect(tableCells[2]).toHaveTextContent('789');
            expect(tableCells[3]).toHaveTextContent('101');
        });
    });
});

/**
 * Bug: forEach never forwards mount/unmount to its items.
 * Found in: lib/element.ts mkUpdateCollection — `attach.mount` / `attach.unmount` are referenced, not called.
 * Expected: mounting/unmounting the element that holds a forEach mounts/unmounts every current item
 *   (and the refs / child components inside it); an item added while unmounted is mounted only when
 *   the enclosing element mounts. See Design Log #257.
 * Actual: item mount/unmount is never invoked by the enclosing element; added items are always mounted.
 */
describe('collection-element mount propagation (DL#257)', () => {
    interface Row {
        id: string;
    }
    interface RowsViewState {
        rows: Row[];
    }

    function makeRows(data: RowsViewState, probes: Map<string, MountProbe>) {
        let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
        return ConstructContext.withRootContext(data, refManager, () =>
            de('div', {}, [
                forEach(
                    (vs: RowsViewState) => vs.rows,
                    (row: Row) => {
                        const probe = mkMountProbe();
                        probes.set(row.id, probe);
                        return e('div', { id: row.id }, [probe.element()]);
                    },
                    'id',
                ),
            ]),
        );
    }

    function mountedStates(probes: Map<string, MountProbe>) {
        return [...probes.entries()].map(([id, probe]) => [id, probe.mounted]);
    }

    it('mounts existing items at construction', () => {
        const probes = new Map<string, MountProbe>();
        makeRows({ rows: [{ id: 'a' }, { id: 'b' }] }, probes);
        expect(mountedStates(probes)).toEqual([
            ['a', true],
            ['b', true],
        ]);
    });

    it('should unmount existing items when the enclosing element is unmounted', () => {
        const probes = new Map<string, MountProbe>();
        const jayElement = makeRows({ rows: [{ id: 'a' }, { id: 'b' }] }, probes);
        jayElement.unmount();
        expect(mountedStates(probes)).toEqual([
            ['a', false],
            ['b', false],
        ]);
    });

    it('should re-mount existing items after an unmount → mount round-trip', () => {
        const probes = new Map<string, MountProbe>();
        const jayElement = makeRows({ rows: [{ id: 'a' }, { id: 'b' }] }, probes);
        jayElement.unmount();
        jayElement.mount();
        expect(mountedStates(probes)).toEqual([
            ['a', true],
            ['b', true],
        ]);
    });

    it('should unmount and re-mount items added after construction', () => {
        const probes = new Map<string, MountProbe>();
        const jayElement = makeRows({ rows: [{ id: 'a' }] }, probes);
        jayElement.update({ rows: [{ id: 'a' }, { id: 'b' }] });
        jayElement.unmount();
        expect(mountedStates(probes)).toEqual([
            ['a', false],
            ['b', false],
        ]);
        jayElement.mount();
        expect(mountedStates(probes)).toEqual([
            ['a', true],
            ['b', true],
        ]);
    });

    it('should not mount an item added while the enclosing element is unmounted', () => {
        const probes = new Map<string, MountProbe>();
        const jayElement = makeRows({ rows: [{ id: 'a' }] }, probes);
        jayElement.unmount();
        jayElement.update({ rows: [{ id: 'a' }, { id: 'b' }] });
        expect(mountedStates(probes)).toEqual([
            ['a', false],
            ['b', false],
        ]);
        jayElement.mount();
        expect(mountedStates(probes)).toEqual([
            ['a', true],
            ['b', true],
        ]);
    });

    it('should not re-mount an item removed while the enclosing element is unmounted', () => {
        const probes = new Map<string, MountProbe>();
        const jayElement = makeRows({ rows: [{ id: 'a' }, { id: 'b' }] }, probes);
        jayElement.unmount();
        jayElement.update({ rows: [{ id: 'a' }] });
        jayElement.mount();
        expect(mountedStates(probes)).toEqual([
            ['a', true],
            ['b', false],
        ]);
    });

    /**
     * Bug guard (DL#257 review B1): gating unmount on removal while unmounted would leak a
     * self-mounted childComp — it is dropped from the item list and no later ancestor unmount reaches it.
     * Expected: an item removed while the enclosing element is unmounted ends unmounted.
     */
    it('should unmount a self-mounting item child that is added and removed while the enclosing element is unmounted', () => {
        const probes = new Map<string, MountProbe>();
        let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
        const jayElement = ConstructContext.withRootContext(
            { rows: [{ id: 'a' }] } as RowsViewState,
            refManager,
            () =>
                de('div', {}, [
                    forEach(
                        (vs: RowsViewState) => vs.rows,
                        (row: Row) => {
                            const probe = mkSelfMountingProbe();
                            probes.set(row.id, probe);
                            return e('div', { id: row.id }, [probe.element()]);
                        },
                        'id',
                    ),
                ]),
        );
        jayElement.unmount();
        jayElement.update({ rows: [{ id: 'a' }, { id: 'b' }] });
        expect(probes.get('b').mounted).toBe(true);
        jayElement.update({ rows: [{ id: 'a' }] });
        expect(probes.get('b').mounted).toBe(false);
    });

    describe('nested in a conditional', () => {
        interface NestedViewState {
            show: boolean;
            rows: Row[];
        }

        function makeNested(data: NestedViewState, probes: Map<string, MountProbe>) {
            let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
            return ConstructContext.withRootContext(data, refManager, () =>
                de('div', {}, [
                    conditional(
                        (vs: NestedViewState) => vs.show,
                        () =>
                            de('ul', {}, [
                                forEach(
                                    (vs: NestedViewState) => vs.rows,
                                    (row: Row) => {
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
        }

        it('should unmount items when the conditional holding the forEach hides', () => {
            const probes = new Map<string, MountProbe>();
            const jayElement = makeNested({ show: true, rows: [{ id: 'a' }] }, probes);
            jayElement.update({ show: false, rows: [{ id: 'a' }] });
            expect(mountedStates(probes)).toEqual([['a', false]]);
            jayElement.update({ show: true, rows: [{ id: 'a' }] });
            expect(mountedStates(probes)).toEqual([['a', true]]);
        });

        it('should unmount items of a forEach inside a conditional when the root unmounts', () => {
            const probes = new Map<string, MountProbe>();
            const jayElement = makeNested({ show: true, rows: [{ id: 'a' }] }, probes);
            jayElement.unmount();
            expect(mountedStates(probes)).toEqual([['a', false]]);
        });
    });

    it('should unmount a conditional child inside an item when the root unmounts', () => {
        const probes = new Map<string, MountProbe>();
        let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
        const jayElement = ConstructContext.withRootContext(
            { rows: [{ id: 'a' }] },
            refManager,
            () =>
                de('div', {}, [
                    forEach(
                        (vs: RowsViewState) => vs.rows,
                        (row: Row) => {
                            const probe = mkMountProbe();
                            probes.set(row.id, probe);
                            return de('div', {}, [conditional(() => true, probe.element)]);
                        },
                        'id',
                    ),
                ]),
        );
        jayElement.unmount();
        expect(mountedStates(probes)).toEqual([['a', false]]);
    });

    it('should mount each initial item exactly once', () => {
        const probes = new Map<string, MountProbe>();
        const jayElement = makeRows({ rows: [{ id: 'a' }, { id: 'b' }] }, probes);
        jayElement.mount();
        expect([...probes.values()].map((probe) => probe.mountCount)).toEqual([1, 1]);
    });

    /**
     * Bug: a subtree built while an ancestor is unmounted mounts its own nested descendants.
     * Found in: lib/element.ts applyListChanges always mounts added items, so the nested forEach of
     *   a newly added item mounts its own items at construction. See Design Log #257 (TL;DR 4, Q4).
     * Expected: the nested item is not mounted until the root mounts, then mounted exactly once.
     * Actual: the nested item is mounted when its enclosing item is added.
     * Also discriminates the Design's `isMounted` start value: it is red if it starts `true`.
     */
    it('should not mount a nested forEach item of an item added while the root is unmounted', () => {
        interface NestedRow {
            id: string;
            inner: Row[];
        }
        const innerProbes = new Map<string, MountProbe>();
        let [refManager, []] = ReferencesManager.for({}, [], [], [], []);
        const jayElement = ConstructContext.withRootContext(
            { rows: [] as NestedRow[] },
            refManager,
            () =>
                de('div', {}, [
                    forEach(
                        (vs: { rows: NestedRow[] }) => vs.rows,
                        () =>
                            de('div', {}, [
                                forEach(
                                    (row: NestedRow) => row.inner,
                                    (inner: Row) => {
                                        const probe = mkMountProbe();
                                        innerProbes.set(inner.id, probe);
                                        return e('span', {}, [probe.element()]);
                                    },
                                    'id',
                                ),
                            ]),
                        'id',
                    ),
                ]),
        );
        jayElement.unmount();
        jayElement.update({ rows: [{ id: 'a', inner: [{ id: 'a1' }] }] });
        expect(innerProbes.get('a1').mountCount).toBe(0);
        jayElement.mount();
        expect(innerProbes.get('a1').mountCount).toBe(1);
    });
});
