import {
    adoptText,
    adoptElement,
    adoptDynamicElement,
    STATIC,
    hydrateForEach,
    hydrateConditional,
    dynamicText as dt,
    dynamicElement as de,
    element as e,
    ReferencesManager,
} from '../../../lib';
import { hydrate } from './hydration-test-utils';
import { mkMountProbe, MountProbe } from '../probe-element';

interface Item {
    id: string;
    name: string;
}

interface ViewState {
    items: Item[];
}

// With scoped coordinates (DL#126), the adopt callback runs within a LOCAL
// scope map built from each item's DOM subtree. The item root has jay-coordinate
// matching the forEach element's coordinate (shared by all items). Inner elements
// use item-scope coordinates (S1/0, etc.).
function forEachAdopt() {
    return [adoptText<Item>((item) => item.name, 'S1/0')];
}

function forEachCreate() {
    return de<Item>('li', {}, [dt((i: Item) => i.name)]);
}

// All forEach items share the same jay-coordinate (the forEach element's position
// in the parent scope). Each item's subtree has item-scope coordinates.
// The itemCoordinate arg tells hydrateForEach which coordinate to resolve per item.
function hydrateForEachTest(html: string, items: Item[]) {
    return hydrate<ViewState>(html, { items }, () =>
        adoptDynamicElement<ViewState>('0', {}, [
            hydrateForEach<ViewState, Item>(
                (vs) => vs.items,
                'id',
                '0/0',
                forEachAdopt,
                (_item, _id) => forEachCreate(),
            ),
        ]),
    );
}

// Items share jay-coordinate="0/0" (the forEach element position in parent scope).
// Each item's span has jay-coordinate="S1/0" in the item scope.
const twoItemsHTML =
    '<ul jay-coordinate="0">' +
    '<li jay-coordinate="0/0"><span jay-coordinate="S1/0">Alice</span></li>' +
    '<li jay-coordinate="0/0"><span jay-coordinate="S1/0">Bob</span></li>' +
    '</ul>';

const oneItemHTML =
    '<ul jay-coordinate="0">' +
    '<li jay-coordinate="0/0"><span jay-coordinate="S1/0">Alice</span></li>' +
    '</ul>';

describe('hydrateForEach', () => {
    // Test #25: adopts all existing items
    it('adopts all existing items — node identity preserved', () => {
        const { root } = hydrateForEachTest(twoItemsHTML, [
            { id: 'a', name: 'Alice' },
            { id: 'b', name: 'Bob' },
        ]);
        // All items share the same coordinate; resolved in document order
        const lis = root.querySelectorAll('[jay-coordinate="0/0"]')!;

        expect(lis.length).toBe(2);
        expect(lis[0].tagName).toBe('LI');
        expect(lis[1].tagName).toBe('LI');
    });

    // Test #26: item dynamic content updates
    it('item dynamic content updates on ViewState change', () => {
        const { jayElement, root } = hydrateForEachTest(twoItemsHTML, [
            { id: 'a', name: 'Alice' },
            { id: 'b', name: 'Bob' },
        ]);

        jayElement.update({
            items: [
                { id: 'a', name: 'Alicia' },
                { id: 'b', name: 'Bobby' },
            ],
        });

        const spans = root.querySelectorAll('[jay-coordinate="S1/0"]');
        expect(spans[0].textContent).toBe('Alicia');
        expect(spans[1].textContent).toBe('Bobby');
    });

    // Test #28: add new item
    it('add new item — creates via createItem callback', () => {
        const { jayElement, root } = hydrateForEachTest(oneItemHTML, [{ id: 'a', name: 'Alice' }]);
        const ul = root.querySelector('[jay-coordinate="0"]')!;

        jayElement.update({
            items: [
                { id: 'a', name: 'Alice' },
                { id: 'c', name: 'Charlie' },
            ],
        });

        const lis = ul.querySelectorAll('li');
        expect(lis.length).toBe(2);
        expect(lis[1].textContent).toBe('Charlie');
    });

    // Test #29: remove item
    it('remove item — removes from DOM', () => {
        const { jayElement, root } = hydrateForEachTest(twoItemsHTML, [
            { id: 'a', name: 'Alice' },
            { id: 'b', name: 'Bob' },
        ]);
        const ul = root.querySelector('[jay-coordinate="0"]')!;

        jayElement.update({ items: [{ id: 'b', name: 'Bob' }] });

        const lis = ul.querySelectorAll('li');
        expect(lis.length).toBe(1);
        expect(lis[0].textContent).toBe('Bob');
    });

    // Test #30: reorder items
    it('reorder items — DOM order matches new array order', () => {
        const { jayElement, root } = hydrateForEachTest(twoItemsHTML, [
            { id: 'a', name: 'Alice' },
            { id: 'b', name: 'Bob' },
        ]);
        const ul = root.querySelector('[jay-coordinate="0"]')!;

        jayElement.update({
            items: [
                { id: 'b', name: 'Bob' },
                { id: 'a', name: 'Alice' },
            ],
        });

        const lis = ul.querySelectorAll('li');
        expect(lis.length).toBe(2);
        expect(lis[0].textContent).toBe('Bob');
        expect(lis[1].textContent).toBe('Alice');
    });

    // Test #31: empty list
    it('empty list — all items removed from DOM', () => {
        const { jayElement, root } = hydrateForEachTest(oneItemHTML, [{ id: 'a', name: 'Alice' }]);
        const ul = root.querySelector('[jay-coordinate="0"]')!;

        jayElement.update({ items: [] });

        expect(ul.querySelectorAll('li').length).toBe(0);
    });

    // Test #32: start from empty list
    it('start from empty list — items created via createItem', () => {
        // An empty list at SSR leaves its coordinate comment (DL#243).
        const { jayElement, root } = hydrateForEachTest(
            '<ul jay-coordinate="0"><!--jc:0/0--></ul>',
            [],
        );
        const ul = root.querySelector('[jay-coordinate="0"]')!;

        jayElement.update({
            items: [
                { id: 'x', name: 'Xavier' },
                { id: 'y', name: 'Yara' },
            ],
        });

        const lis = ul.querySelectorAll('li');
        expect(lis.length).toBe(2);
        expect(lis[0].textContent).toBe('Xavier');
        expect(lis[1].textContent).toBe('Yara');
    });
});

describe('hydrateForEach with static siblings (Kindergarten positioning)', () => {
    interface SiblingViewState {
        title: string;
        items: Item[];
    }

    // SSR HTML: h1 before list, button after list.
    // forEach items share jay-coordinate="0/1" (position in parent scope).
    const withSiblingsHTML =
        '<div jay-coordinate="0">' +
        '<h1 jay-coordinate="0/0">Title</h1>' +
        '<li jay-coordinate="0/1"><span jay-coordinate="S1/0">Alice</span></li>' +
        '<li jay-coordinate="0/1"><span jay-coordinate="S1/0">Bob</span></li>' +
        '<button jay-coordinate="0/2">Add</button>' +
        '</div>';

    function hydrateWithSiblings(title: string, items: Item[]) {
        return hydrate<SiblingViewState>(withSiblingsHTML, { title, items }, () =>
            adoptDynamicElement<SiblingViewState>('0', {}, [
                adoptText<SiblingViewState>((vs) => vs.title, '0/0'),
                hydrateForEach<SiblingViewState, Item>(
                    (vs) => vs.items,
                    'id',
                    '0/1',
                    forEachAdopt,
                    (_item, _id) => forEachCreate(),
                ),
                STATIC,
            ]),
        );
    }

    it('add item inserts after existing items, before button', () => {
        const { jayElement, root } = hydrateWithSiblings('Title', [
            { id: 'a', name: 'Alice' },
            { id: 'b', name: 'Bob' },
        ]);
        const container = root.querySelector('[jay-coordinate="0"]')!;

        jayElement.update({
            title: 'Title',
            items: [
                { id: 'a', name: 'Alice' },
                { id: 'b', name: 'Bob' },
                { id: 'c', name: 'Charlie' },
            ],
        });

        // Verify order: h1, Alice, Bob, Charlie, button
        const children = Array.from(container.childNodes).filter(
            (n) => n.nodeType === Node.ELEMENT_NODE,
        );
        expect(children[0].nodeName).toBe('H1');
        expect(children[1].textContent).toBe('Alice');
        expect(children[2].textContent).toBe('Bob');
        expect(children[3].textContent).toBe('Charlie');
        expect(children[4].nodeName).toBe('BUTTON');
    });

    it('remove all items preserves surrounding siblings', () => {
        const { jayElement, root } = hydrateWithSiblings('Title', [
            { id: 'a', name: 'Alice' },
            { id: 'b', name: 'Bob' },
        ]);
        const container = root.querySelector('[jay-coordinate="0"]')!;

        jayElement.update({ title: 'Title', items: [] });

        const children = Array.from(container.childNodes).filter(
            (n) => n.nodeType === Node.ELEMENT_NODE,
        );
        expect(children.length).toBe(2);
        expect(children[0].nodeName).toBe('H1');
        expect(children[1].nodeName).toBe('BUTTON');
    });

    it('add items from empty preserves position between siblings', () => {
        const emptyHTML =
            '<div jay-coordinate="0">' +
            '<h1 jay-coordinate="0/0">Title</h1>' +
            '<!--jc:0/1-->' +
            '<button jay-coordinate="0/2">Add</button>' +
            '</div>';

        const { jayElement, root } = hydrate<SiblingViewState>(
            emptyHTML,
            { title: 'Title', items: [] },
            () =>
                adoptDynamicElement<SiblingViewState>('0', {}, [
                    adoptText<SiblingViewState>((vs) => vs.title, '0/0'),
                    hydrateForEach<SiblingViewState, Item>(
                        (vs) => vs.items,
                        'id',
                        '0/1',
                        forEachAdopt,
                        (_item, _id) => forEachCreate(),
                    ),
                    STATIC,
                ]),
        );
        const container = root.querySelector('[jay-coordinate="0"]')!;

        jayElement.update({
            title: 'Title',
            items: [{ id: 'x', name: 'Xavier' }],
        });

        const children = Array.from(container.childNodes).filter(
            (n) => n.nodeType === Node.ELEMENT_NODE,
        );
        expect(children[0].nodeName).toBe('H1');
        expect(children[1].textContent).toBe('Xavier');
        expect(children[2].nodeName).toBe('BUTTON');
    });
});

describe('hydrateConditional + forEach + STATIC (mixed children)', () => {
    interface MixedViewState {
        show: boolean;
        label: string;
        items: Item[];
    }

    it('conditional toggle does not displace forEach items or static siblings', () => {
        const html =
            '<div jay-coordinate="0">' +
            '<h1 jay-coordinate="0/0">Header</h1>' +
            '<span jay-coordinate="0/1">Conditional</span>' +
            '<li jay-coordinate="0/2"><span jay-coordinate="S1/0">Alice</span></li>' +
            '<p>Footer</p>' +
            '</div>';

        const { jayElement, root } = hydrate<MixedViewState>(
            html,
            { show: true, label: 'Conditional', items: [{ id: 'a', name: 'Alice' }] },
            () =>
                adoptDynamicElement<MixedViewState>('0', {}, [
                    STATIC,
                    hydrateConditional<MixedViewState>(
                        (vs) => vs.show,
                        () => adoptText<MixedViewState>((vs) => vs.label, '0/1'),
                        undefined,
                        '0/1',
                    ),
                    hydrateForEach<MixedViewState, Item>(
                        (vs) => vs.items,
                        'id',
                        '0/2',
                        forEachAdopt,
                        (_item, _id) => forEachCreate(),
                    ),
                    STATIC,
                ]),
        );
        const container = root.querySelector('[jay-coordinate="0"]')!;

        // Hide conditional
        jayElement.update({
            show: false,
            label: 'Conditional',
            items: [{ id: 'a', name: 'Alice' }],
        });

        let elements = Array.from(container.childNodes).filter(
            (n) => n.nodeType === Node.ELEMENT_NODE,
        );
        expect(elements[0].nodeName).toBe('H1');
        // conditional removed, forEach item should be at index 1
        expect(elements[1].textContent).toBe('Alice');
        expect(elements[2].nodeName).toBe('P');

        // Show conditional again
        jayElement.update({
            show: true,
            label: 'Conditional',
            items: [{ id: 'a', name: 'Alice' }],
        });

        elements = Array.from(container.childNodes).filter((n) => n.nodeType === Node.ELEMENT_NODE);
        expect(elements[0].nodeName).toBe('H1');
        expect(elements[1].textContent).toBe('Conditional');
        expect(elements[2].textContent).toBe('Alice');
        expect(elements[3].nodeName).toBe('P');
    });

    it('add forEach item while conditional is hidden - correct position', () => {
        const html =
            '<div jay-coordinate="0">' +
            '<span jay-coordinate="0/0">Visible</span>' +
            '<li jay-coordinate="0/1"><span jay-coordinate="S1/0">Alice</span></li>' +
            '</div>';

        const { jayElement, root } = hydrate<MixedViewState>(
            html,
            { show: true, label: 'Visible', items: [{ id: 'a', name: 'Alice' }] },
            () =>
                adoptDynamicElement<MixedViewState>('0', {}, [
                    hydrateConditional<MixedViewState>(
                        (vs) => vs.show,
                        () => adoptText<MixedViewState>((vs) => vs.label, '0/0'),
                        undefined,
                        '0/0',
                    ),
                    hydrateForEach<MixedViewState, Item>(
                        (vs) => vs.items,
                        'id',
                        '0/1',
                        forEachAdopt,
                        (_item, _id) => forEachCreate(),
                    ),
                ]),
        );
        const container = root.querySelector('[jay-coordinate="0"]')!;

        // Hide conditional, add item
        jayElement.update({
            show: false,
            label: 'Visible',
            items: [
                { id: 'a', name: 'Alice' },
                { id: 'b', name: 'Bob' },
            ],
        });

        let elements = Array.from(container.childNodes).filter(
            (n) => n.nodeType === Node.ELEMENT_NODE,
        );
        // conditional hidden, two forEach items
        expect(elements.length).toBe(2);
        expect(elements[0].textContent).toBe('Alice');
        expect(elements[1].textContent).toBe('Bob');

        // Show conditional again
        jayElement.update({
            show: true,
            label: 'Back',
            items: [
                { id: 'a', name: 'Alice' },
                { id: 'b', name: 'Bob' },
            ],
        });

        elements = Array.from(container.childNodes).filter((n) => n.nodeType === Node.ELEMENT_NODE);
        expect(elements.length).toBe(3);
        expect(elements[0].textContent).toBe('Back');
        expect(elements[1].textContent).toBe('Alice');
        expect(elements[2].textContent).toBe('Bob');
    });
});

// DL#193 Capability A — item leaves that bind `{$parent.…}` receive the parent data as a
// positional `_p1` param. `dependsOnParent` weakens hydrateForEach's collection/per-item
// gates so a parent-only change (items array ref unchanged) still re-runs the leaves.
describe('hydrateForEach with $parent bindings (dependsOnParent)', () => {
    interface ParentBindingViewState {
        listTitle: string;
        items: Item[];
    }

    // Each item's title span binds `_p1.listTitle`; name span binds the item's own name.
    const parentBindingHTML =
        '<ul jay-coordinate="0">' +
        '<li jay-coordinate="0/0">' +
        '<span jay-coordinate="S1/0">Alice</span>' +
        '<span jay-coordinate="S1/1">Sales</span>' +
        '</li>' +
        '<li jay-coordinate="0/0">' +
        '<span jay-coordinate="S1/0">Bob</span>' +
        '<span jay-coordinate="S1/1">Sales</span>' +
        '</li>' +
        '</ul>';

    function hydrateParentBinding(vs: ParentBindingViewState) {
        return hydrate<ParentBindingViewState>(parentBindingHTML, vs, () =>
            adoptDynamicElement<ParentBindingViewState>('0', {}, [
                hydrateForEach<ParentBindingViewState, Item>(
                    (state) => state.items,
                    'id',
                    '0/0',
                    () => [
                        adoptText<Item>((item) => item.name, 'S1/0'),
                        adoptText<Item>(
                            (_item, _p1: ParentBindingViewState) => _p1.listTitle,
                            'S1/1',
                        ),
                    ],
                    (_item, _id) =>
                        de<Item>('li', {}, [
                            e('span', {}, [dt((i: Item) => i.name)]),
                            e('span', {}, [
                                dt((_i: Item, _p1: ParentBindingViewState) => _p1.listTitle),
                            ]),
                        ]),
                    true,
                ),
            ]),
        );
    }

    it('re-runs $parent leaves when the parent changes and the items array ref is unchanged', () => {
        const items: Item[] = [
            { id: 'a', name: 'Alice' },
            { id: 'b', name: 'Bob' },
        ];
        const { jayElement, root } = hydrateParentBinding({ listTitle: 'Sales', items });

        // Update ONLY the parent field; pass the SAME items array reference so the
        // collection gate (items !== lastItems) short-circuits — dependsOnParent must
        // still re-run the item leaves against the live parent.
        jayElement.update({ listTitle: 'Marketing', items });

        const titles = root.querySelectorAll('[jay-coordinate="S1/1"]');
        expect(titles[0].textContent).toBe('Marketing');
        expect(titles[1].textContent).toBe('Marketing');
    });
});

describe('nested hydrateForEach — ref coordinates include both trackBy levels', () => {
    interface Choice {
        choiceId: string;
        label: string;
    }
    interface Group {
        groupId: string;
        choices: Choice[];
    }
    interface NestedViewState {
        groups: Group[];
    }

    // SSR HTML: outer forEach with inner forEach, refs on inner items
    // Outer items share 0/0. Inner items share S1/0/1.
    // Inner item content at S2/0.
    const nestedHTML =
        '<div jay-coordinate="0">' +
        // Group g1: 2 choices
        '<div jay-coordinate="0/0">' +
        '<span jay-coordinate="S1/0">Group 1</span>' +
        '<div jay-coordinate="S1/0/1"><span jay-coordinate="S2/0">Choice A</span></div>' +
        '<div jay-coordinate="S1/0/1"><span jay-coordinate="S2/0">Choice B</span></div>' +
        '</div>' +
        // Group g2: 1 choice
        '<div jay-coordinate="0/0">' +
        '<span jay-coordinate="S1/0">Group 2</span>' +
        '<div jay-coordinate="S1/0/1"><span jay-coordinate="S2/0">Choice C</span></div>' +
        '</div>' +
        '</div>';

    it('ref coordinates include both outer and inner trackBy values', () => {
        const choiceRefName = 'choiceRef';

        const [refManager, [choiceRef]] = ReferencesManager.for({}, [], [choiceRefName], [], []);

        const viewState: NestedViewState = {
            groups: [
                {
                    groupId: 'g1',
                    choices: [
                        { choiceId: 'c1', label: 'Choice A' },
                        { choiceId: 'c2', label: 'Choice B' },
                    ],
                },
                {
                    groupId: 'g2',
                    choices: [{ choiceId: 'c3', label: 'Choice C' }],
                },
            ],
        };

        const { jayElement } = hydrate<NestedViewState>(
            nestedHTML,
            viewState,
            () =>
                adoptDynamicElement<NestedViewState>('0', {}, [
                    hydrateForEach<NestedViewState, Group>(
                        (vs) => vs.groups,
                        'groupId',
                        '0/0',
                        () => [
                            adoptDynamicElement<Group>('0/0', {}, [
                                STATIC,
                                hydrateForEach<Group, Choice>(
                                    (g) => g.choices,
                                    'choiceId',
                                    'S1/0/1',
                                    () => [adoptElement<Choice>('S2/0', {}, [], choiceRef())],
                                    (_choice) =>
                                        e('div', {}, [e('span', {}, [dt((c: Choice) => c.label)])]),
                                ),
                            ]),
                        ],
                        (_group) => de('div', {}, [dt((g: Group) => g.groupId)]),
                    ),
                ]),
            refManager,
        );

        const mockCallback = vi.fn((a, b, c) => undefined);
        jayElement.refs[choiceRefName].map(mockCallback);

        expect(mockCallback.mock.calls.length).toBe(3);
        // Each coordinate should include [outerGroupId, innerChoiceId, refName]
        expect(mockCallback.mock.calls[0][2]).toEqual(['g1', 'c1', choiceRefName]);
        expect(mockCallback.mock.calls[1][2]).toEqual(['g1', 'c2', choiceRefName]);
        expect(mockCallback.mock.calls[2][2]).toEqual(['g2', 'c3', choiceRefName]);
    });
});

// DL#241 G1 — an inner `forEach="$parent.tags"` compiles to a getter widened with `_p1`; the
// runtime supplies the enclosing scope's parent chain both at adoption and on update.
describe('hydrateForEach with a $parent collection getter', () => {
    interface Tag {
        label: string;
    }
    interface Row {
        id: string;
    }
    interface TagsViewState {
        tags: Tag[];
        rows: Row[];
    }

    // Outer rows share 0/0. Inner tag items share S1/0 in the row scope; tag text at S2/0.
    const tagsHTML =
        '<div jay-coordinate="0">' +
        '<div jay-coordinate="0/0">' +
        '<b jay-coordinate="S1/0"><i jay-coordinate="S2/0">x</i></b>' +
        '</div>' +
        '<div jay-coordinate="0/0">' +
        '<b jay-coordinate="S1/0"><i jay-coordinate="S2/0">x</i></b>' +
        '</div>' +
        '</div>';

    function hydrateTags(vs: TagsViewState) {
        return hydrate<TagsViewState>(tagsHTML, vs, () =>
            adoptDynamicElement<TagsViewState>('0', {}, [
                hydrateForEach<TagsViewState, Row>(
                    (state) => state.rows,
                    'id',
                    '0/0',
                    () => [
                        adoptDynamicElement<Row>('0/0', {}, [
                            hydrateForEach<Row, Tag>(
                                (_row, _p1: TagsViewState) => _p1.tags,
                                'label',
                                'S1/0',
                                () => [adoptText<Tag>((tag) => tag.label, 'S2/0')],
                                (_tag) => e('b', {}, [e('i', {}, [dt((t: Tag) => t.label)])]),
                            ),
                        ]),
                    ],
                    (_row) => de('div', {}, []),
                    true,
                ),
            ]),
        );
    }

    it('adopts and updates a collection read from the parent scope', () => {
        const rows = [{ id: 'r1' }, { id: 'r2' }];
        const { jayElement, root } = hydrateTags({ tags: [{ label: 'x' }], rows });
        jayElement.update({ tags: [{ label: 'x' }, { label: 'y' }], rows });
        const labels = [...root.querySelectorAll('i')].map((n) => n.textContent);
        expect(labels).toEqual(['x', 'y', 'x', 'y']);
    });
});

// A forEach item root holding dynamic text directly (`<li forEach="items">{name}</li>`): the compiler
// adopts the text at the item root coordinate, which the item's local scope map contains.
describe('hydrateForEach with text directly on the item root', () => {
    const textRootHTML =
        '<ul jay-coordinate="0">' +
        '<li jay-coordinate="0/0">Alice</li>' +
        '<li jay-coordinate="0/0">Bob</li>' +
        '</ul>';

    it('adopts the item root text and updates it', () => {
        const { jayElement, root } = hydrate<ViewState>(
            textRootHTML,
            {
                items: [
                    { id: 'a', name: 'Alice' },
                    { id: 'b', name: 'Bob' },
                ],
            },
            () =>
                adoptDynamicElement<ViewState>('0', {}, [
                    hydrateForEach<ViewState, Item>(
                        (vs) => vs.items,
                        'id',
                        '0/0',
                        () => [adoptText<Item>((item) => item.name, '0/0')],
                        (_item) => e('li', {}, [dt((i: Item) => i.name)]),
                    ),
                ]),
        );
        const before = [...root.querySelectorAll('li')];
        jayElement.update({
            items: [
                { id: 'a', name: 'Alicia' },
                { id: 'b', name: 'Bob' },
            ],
        });
        const after = [...root.querySelectorAll('li')];
        expect(after.map((n) => n.textContent)).toEqual(['Alicia', 'Bob']);
        expect(after[0]).toBe(before[0]); // adopted, not re-created
    });
});

// DL#243 — an empty list at SSR leaves its coordinate comment; it stays the group's LAST node, so
// item positions 0..n-1 keep their meaning through add / move / remove.
describe('hydrateForEach — coordinate comment of an empty list (DL#243)', () => {
    interface SiblingViewState {
        items: Item[];
    }
    const html =
        '<div jay-coordinate="0"><h1>Title</h1><!--jc:0/1--><button jay-coordinate="0/2">Add</button></div>';

    function setup() {
        return hydrate<SiblingViewState>(html, { items: [] }, () =>
            adoptDynamicElement<SiblingViewState>('0', {}, [
                STATIC,
                hydrateForEach<SiblingViewState, Item>(
                    (vs) => vs.items,
                    'id',
                    '0/1',
                    forEachAdopt,
                    (_item, _id) => forEachCreate(),
                ),
                adoptElement<SiblingViewState>('0/2', {}),
            ]),
        );
    }
    const a = { id: 'a', name: 'A' };
    const b = { id: 'b', name: 'B' };
    const c = { id: 'c', name: 'C' };

    it('adds, moves and removes items before the comment', () => {
        const { jayElement, root } = setup();
        const container = root.querySelector('[jay-coordinate="0"]')!;
        const inner = () => container.innerHTML.replace(/ jay-coordinate="[^"]*"/g, '');

        jayElement.update({ items: [a, b] });
        expect(inner()).toBe('<h1>Title</h1><li>A</li><li>B</li><!--jc:0/1--><button>Add</button>');

        jayElement.update({ items: [b, a, c] });
        expect(inner()).toBe(
            '<h1>Title</h1><li>B</li><li>A</li><li>C</li><!--jc:0/1--><button>Add</button>',
        );

        jayElement.update({ items: [a] });
        expect(inner()).toBe('<h1>Title</h1><li>A</li><!--jc:0/1--><button>Add</button>');

        jayElement.update({ items: [] });
        expect(inner()).toBe('<h1>Title</h1><!--jc:0/1--><button>Add</button>');
    });
});

/**
 * Bug: an item created by hydrateForEach while the enclosing element is unmounted is mounted
 *   anyway (shared applyListChanges always calls elem.mount()).
 * Found in: lib/element.ts applyListChanges, called from lib/hydrate.ts hydrateForEach.
 * Expected: the new item is mounted only when the enclosing element mounts. See Design Log #264.
 * Actual: the new item is mounted immediately.
 */
describe('hydrateForEach mount propagation (DL#264)', () => {
    it('should not mount an item added while the hydrated element is unmounted', () => {
        const probes = new Map<string, MountProbe>();
        const { jayElement } = hydrate<ViewState>(
            oneItemHTML,
            { items: [{ id: 'a', name: 'Alice' }] },
            () =>
                adoptDynamicElement<ViewState>('0', {}, [
                    hydrateForEach<ViewState, Item>(
                        (vs) => vs.items,
                        'id',
                        '0/0',
                        forEachAdopt,
                        (item) => {
                            const probe = mkMountProbe();
                            probes.set(item.id, probe);
                            return de<Item>('li', {}, [probe.element()]);
                        },
                    ),
                ]),
        );
        jayElement.unmount();
        jayElement.update({
            items: [
                { id: 'a', name: 'Alice' },
                { id: 'b', name: 'Bob' },
            ],
        });
        expect(probes.get('b')!.mounted).toBe(false);
        jayElement.mount();
        expect(probes.get('b')!.mounted).toBe(true);
    });
});
