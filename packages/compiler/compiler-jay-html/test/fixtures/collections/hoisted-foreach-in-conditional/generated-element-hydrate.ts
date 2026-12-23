import {
    BaseJayElement,
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    conditional as c,
    dynamicElement as de,
    forEach,
    ConstructContext,
    HTMLElementCollectionProxy,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    hydrateConditional,
    hydrateForEach,
    adoptDynamicElement,
} from '@jay-framework/runtime';

export interface TagOfItemOfHoistedForeachInConditionalViewState {
    id: string;
    label: string;
}

export interface ItemOfHoistedForeachInConditionalViewState {
    id: string;
    name: string;
    selected: boolean;
    tags: Array<TagOfItemOfHoistedForeachInConditionalViewState>;
}

export interface HoistedForeachInConditionalViewState {
    listOpen: boolean;
    items: Array<ItemOfHoistedForeachInConditionalViewState>;
}

export interface HoistedForeachInConditionalElementRefs {
    items: {
        remove: HTMLElementCollectionProxy<
            ItemOfHoistedForeachInConditionalViewState,
            HTMLButtonElement
        >;
    };
}

export type HoistedForeachInConditionalSlowViewState = {};
export type HoistedForeachInConditionalFastViewState = HoistedForeachInConditionalViewState;
export type HoistedForeachInConditionalInteractiveViewState = HoistedForeachInConditionalViewState;

export type HoistedForeachInConditionalElement = JayElement<
    HoistedForeachInConditionalViewState,
    HoistedForeachInConditionalElementRefs
>;
export type HoistedForeachInConditionalElementRender = RenderElement<
    HoistedForeachInConditionalViewState,
    HoistedForeachInConditionalElementRefs,
    HoistedForeachInConditionalElement
>;
export type HoistedForeachInConditionalElementPreRender = [
    HoistedForeachInConditionalElementRefs,
    HoistedForeachInConditionalElementRender,
];
export type HoistedForeachInConditionalContract = JayContract<
    HoistedForeachInConditionalViewState,
    HoistedForeachInConditionalElementRefs,
    HoistedForeachInConditionalSlowViewState,
    HoistedForeachInConditionalFastViewState,
    HoistedForeachInConditionalInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): HoistedForeachInConditionalElementPreRender {
    const [tagsRefManager, []] = ReferencesManager.for(options, [], [], [], []);
    const [itemsRefManager, [refRemove]] = ReferencesManager.for(options, [], ['remove'], [], [], {
        tags: tagsRefManager,
    });
    const [refManager, []] = ReferencesManager.for(options, [], [], [], [], {
        items: itemsRefManager,
    });
    const create_S1_1 = (): BaseJayElement<ItemOfHoistedForeachInConditionalViewState> =>
        e('b', {}, [dt((vs1) => vs1.name)]);
    const create_S1_2 = (
        vs2: TagOfItemOfHoistedForeachInConditionalViewState,
    ): BaseJayElement<TagOfItemOfHoistedForeachInConditionalViewState> =>
        e('i', {}, [
            e('u', {}, [dt((vs2) => vs2.label)]),
            e('u', {}, [
                dt(
                    (
                        vs2: TagOfItemOfHoistedForeachInConditionalViewState,
                        _p1: ItemOfHoistedForeachInConditionalViewState,
                    ) => _p1.name,
                ),
            ]),
        ]);
    const create_S0_0_0_0 = (
        vs1: ItemOfHoistedForeachInConditionalViewState,
    ): BaseJayElement<ItemOfHoistedForeachInConditionalViewState> =>
        de('li', {}, [
            e('button', {}, [dt((vs1) => vs1.name)], refRemove()),
            c((vs1) => vs1.selected, create_S1_1),
            forEach(
                (vs1: ItemOfHoistedForeachInConditionalViewState) => vs1.tags,
                create_S1_2,
                'id',
                true,
            ),
        ]);
    const create_S0_0_0 = (): BaseJayElement<HoistedForeachInConditionalViewState> =>
        de('ul', {}, [
            forEach((vs: HoistedForeachInConditionalViewState) => vs.items, create_S0_0_0_0, 'id'),
        ]);
    const render = (viewState: HoistedForeachInConditionalViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                hydrateConditional(
                    (vs) => vs.listOpen,
                    () =>
                        adoptDynamicElement('S0/0/0', {}, [
                            hydrateForEach(
                                (vs: HoistedForeachInConditionalViewState) => vs.items,
                                'id',
                                'S0/0/0/0',
                                (vs1: ItemOfHoistedForeachInConditionalViewState) => [
                                    adoptDynamicElement('S0/0/0/0', {}, [
                                        adoptElement(
                                            'S1/0',
                                            {},
                                            [adoptText((vs1) => vs1.name, 'S1/0')],
                                            refRemove(),
                                        ),
                                        hydrateConditional(
                                            (vs1) => vs1.selected,
                                            () => adoptText((vs1) => vs1.name, 'S1/1'),
                                            create_S1_1,
                                            'S1/1',
                                        ),
                                        hydrateForEach(
                                            (vs1: ItemOfHoistedForeachInConditionalViewState) =>
                                                vs1.tags,
                                            'id',
                                            'S1/2',
                                            (
                                                vs2: TagOfItemOfHoistedForeachInConditionalViewState,
                                            ) => [
                                                adoptText((vs2) => vs2.label, 'S2/0'),
                                                adoptText(
                                                    (
                                                        vs2: TagOfItemOfHoistedForeachInConditionalViewState,
                                                        _p1: ItemOfHoistedForeachInConditionalViewState,
                                                    ) => _p1.name,
                                                    'S2/1',
                                                ),
                                            ],
                                            create_S1_2,
                                            true,
                                        ),
                                    ]),
                                ],
                                create_S0_0_0_0,
                            ),
                        ]),
                    create_S0_0_0,
                    'S0/0/0',
                ),
            ]),
        ) as HoistedForeachInConditionalElement;
    return [refManager.getPublicAPI() as HoistedForeachInConditionalElementRefs, render];
}
