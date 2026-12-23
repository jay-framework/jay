import {
    BaseJayElement,
    JayElement,
    element as e,
    dynamicText as dt,
    dynamicAttribute as da,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    hydrateForEach,
    adoptDynamicElement,
} from '@jay-framework/runtime';

export interface TagOfForeachTextItemViewState {
    label: string;
    color: string;
}

export interface ForeachTextItemViewState {
    tags: Array<TagOfForeachTextItemViewState>;
}

export interface ForeachTextItemElementRefs {}

export type ForeachTextItemSlowViewState = {};
export type ForeachTextItemFastViewState = ForeachTextItemViewState;
export type ForeachTextItemInteractiveViewState = ForeachTextItemViewState;

export type ForeachTextItemElement = JayElement<
    ForeachTextItemViewState,
    ForeachTextItemElementRefs
>;
export type ForeachTextItemElementRender = RenderElement<
    ForeachTextItemViewState,
    ForeachTextItemElementRefs,
    ForeachTextItemElement
>;
export type ForeachTextItemElementPreRender = [
    ForeachTextItemElementRefs,
    ForeachTextItemElementRender,
];
export type ForeachTextItemContract = JayContract<
    ForeachTextItemViewState,
    ForeachTextItemElementRefs,
    ForeachTextItemSlowViewState,
    ForeachTextItemFastViewState,
    ForeachTextItemInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): ForeachTextItemElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S0_0_0 = (
        vs1: TagOfForeachTextItemViewState,
    ): BaseJayElement<TagOfForeachTextItemViewState> => e('span', {}, [dt((vs1) => vs1.label)]);
    const create_S0_0_1 = (
        vs1: TagOfForeachTextItemViewState,
    ): BaseJayElement<TagOfForeachTextItemViewState> =>
        e('b', { class: da((vs1) => vs1.color) }, [dt((vs1) => vs1.label)]);
    const create_S0_0_2 = (
        vs1: TagOfForeachTextItemViewState,
    ): BaseJayElement<TagOfForeachTextItemViewState> =>
        e('p', {}, [dt((vs1) => `${vs1.label} is `), e('i', {}, [dt((vs1) => vs1.color)])]);
    const render = (viewState: ForeachTextItemViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                hydrateForEach(
                    (vs: ForeachTextItemViewState) => vs.tags,
                    'label',
                    'S0/0/0',
                    (vs1: TagOfForeachTextItemViewState) => [
                        adoptText((vs1) => vs1.label, 'S0/0/0'),
                    ],
                    create_S0_0_0,
                ),
                hydrateForEach(
                    (vs: ForeachTextItemViewState) => vs.tags,
                    'label',
                    'S0/0/1',
                    (vs1: TagOfForeachTextItemViewState) => [
                        adoptElement('S0/0/1', { class: da((vs1) => vs1.color) }, [
                            adoptText((vs1) => vs1.label, 'S0/0/1'),
                        ]),
                    ],
                    create_S0_0_1,
                ),
                hydrateForEach(
                    (vs: ForeachTextItemViewState) => vs.tags,
                    'label',
                    'S0/0/2',
                    (vs1: TagOfForeachTextItemViewState) => [
                        adoptDynamicElement('S0/0/2', {}, [
                            adoptText((vs1) => `${vs1.label} is `, 'S3/t0'),
                            adoptText((vs1) => vs1.color, 'S3/0'),
                        ]),
                    ],
                    create_S0_0_2,
                ),
            ]),
        ) as ForeachTextItemElement;
    return [refManager.getPublicAPI() as ForeachTextItemElementRefs, render];
}
