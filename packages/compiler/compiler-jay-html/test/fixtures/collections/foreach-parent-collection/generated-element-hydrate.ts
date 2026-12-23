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
    RenderElementOptions,
    JayContract,
    adoptText,
    hydrateConditional,
    hydrateForEach,
    adoptDynamicElement,
} from '@jay-framework/runtime';

export interface TagOfForeachParentCollectionViewState {
    label: string;
}

export interface ItemOfForeachParentCollectionViewState {
    name: string;
    id: string;
}

export interface ForeachParentCollectionViewState {
    showTags: boolean;
    tags: Array<TagOfForeachParentCollectionViewState>;
    items: Array<ItemOfForeachParentCollectionViewState>;
}

export interface ForeachParentCollectionElementRefs {}

export type ForeachParentCollectionSlowViewState = {};
export type ForeachParentCollectionFastViewState = ForeachParentCollectionViewState;
export type ForeachParentCollectionInteractiveViewState = ForeachParentCollectionViewState;

export type ForeachParentCollectionElement = JayElement<
    ForeachParentCollectionViewState,
    ForeachParentCollectionElementRefs
>;
export type ForeachParentCollectionElementRender = RenderElement<
    ForeachParentCollectionViewState,
    ForeachParentCollectionElementRefs,
    ForeachParentCollectionElement
>;
export type ForeachParentCollectionElementPreRender = [
    ForeachParentCollectionElementRefs,
    ForeachParentCollectionElementRender,
];
export type ForeachParentCollectionContract = JayContract<
    ForeachParentCollectionViewState,
    ForeachParentCollectionElementRefs,
    ForeachParentCollectionSlowViewState,
    ForeachParentCollectionFastViewState,
    ForeachParentCollectionInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): ForeachParentCollectionElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S1_1_0 = (
        vs2: TagOfForeachParentCollectionViewState,
    ): BaseJayElement<TagOfForeachParentCollectionViewState> =>
        e('span', {}, [
            e('i', {}, [
                dt(
                    (
                        vs2: TagOfForeachParentCollectionViewState,
                        _p1: ItemOfForeachParentCollectionViewState,
                    ) => `${vs2.label} of ${_p1.name}`,
                ),
            ]),
        ]);
    const create_S1_1 = (): BaseJayElement<ItemOfForeachParentCollectionViewState> =>
        de('div', {}, [
            forEach(
                (
                    vs1: ItemOfForeachParentCollectionViewState,
                    _p1: ForeachParentCollectionViewState,
                ) => _p1.tags,
                create_S1_1_0,
                'label',
                true,
            ),
        ]);
    const create_S0_0_0 = (
        vs1: ItemOfForeachParentCollectionViewState,
    ): BaseJayElement<ItemOfForeachParentCollectionViewState> =>
        de('li', {}, [
            e('span', { class: 'name' }, [dt((vs1) => vs1.name)]),
            c(
                (
                    vs1: ItemOfForeachParentCollectionViewState,
                    _p1: ForeachParentCollectionViewState,
                ) => _p1.showTags,
                create_S1_1,
            ),
        ]);
    const render = (viewState: ForeachParentCollectionViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                hydrateForEach(
                    (vs: ForeachParentCollectionViewState) => vs.items,
                    'id',
                    'S0/0/0',
                    (vs1: ItemOfForeachParentCollectionViewState) => [
                        adoptDynamicElement('S0/0/0', {}, [
                            adoptText((vs1) => vs1.name, 'S1/0'),
                            hydrateConditional(
                                (
                                    vs1: ItemOfForeachParentCollectionViewState,
                                    _p1: ForeachParentCollectionViewState,
                                ) => _p1.showTags,
                                () =>
                                    adoptDynamicElement('S1/1', {}, [
                                        hydrateForEach(
                                            (
                                                vs1: ItemOfForeachParentCollectionViewState,
                                                _p1: ForeachParentCollectionViewState,
                                            ) => _p1.tags,
                                            'label',
                                            'S1/1/0',
                                            (vs2: TagOfForeachParentCollectionViewState) => [
                                                adoptText(
                                                    (
                                                        vs2: TagOfForeachParentCollectionViewState,
                                                        _p1: ItemOfForeachParentCollectionViewState,
                                                    ) => `${vs2.label} of ${_p1.name}`,
                                                    'S2/0',
                                                ),
                                            ],
                                            create_S1_1_0,
                                            true,
                                        ),
                                    ]),
                                create_S1_1,
                                'S1/1',
                            ),
                        ]),
                    ],
                    create_S0_0_0,
                    true,
                ),
            ]),
        ) as ForeachParentCollectionElement;
    return [refManager.getPublicAPI() as ForeachParentCollectionElementRefs, render];
}
