import {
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

export function render(options?: RenderElementOptions): ForeachParentCollectionElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: ForeachParentCollectionViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            de('ul', {}, [
                forEach(
                    (vs: ForeachParentCollectionViewState) => vs.items,
                    (vs1: ItemOfForeachParentCollectionViewState) => {
                        return de('li', {}, [
                            e('span', { class: 'name' }, [dt((vs1) => vs1.name)]),
                            c(
                                (
                                    vs1: ItemOfForeachParentCollectionViewState,
                                    _p1: ForeachParentCollectionViewState,
                                ) => _p1.showTags,
                                () =>
                                    de('div', {}, [
                                        forEach(
                                            (
                                                vs1: ItemOfForeachParentCollectionViewState,
                                                _p1: ForeachParentCollectionViewState,
                                            ) => _p1.tags,
                                            (vs2: TagOfForeachParentCollectionViewState) => {
                                                return e('span', {}, [
                                                    e('i', {}, [
                                                        dt(
                                                            (
                                                                vs2: TagOfForeachParentCollectionViewState,
                                                                _p1: ItemOfForeachParentCollectionViewState,
                                                            ) => `${vs2.label} of ${_p1.name}`,
                                                        ),
                                                    ]),
                                                ]);
                                            },
                                            'label',
                                            true,
                                        ),
                                    ]),
                            ),
                        ]);
                    },
                    'id',
                    true,
                ),
            ]),
        ) as ForeachParentCollectionElement;
    return [refManager.getPublicAPI() as ForeachParentCollectionElementRefs, render];
}
