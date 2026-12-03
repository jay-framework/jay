import {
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
    const render = (viewState: ForeachTextItemViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                hydrateForEach(
                    (vs: ForeachTextItemViewState) => vs.tags,
                    'label',
                    'S0/0/0',
                    (vs1: TagOfForeachTextItemViewState) => [
                        adoptText('S0/0/0', (vs1) => vs1.label),
                    ],
                    (vs1: TagOfForeachTextItemViewState) => {
                        return e('span', {}, [dt((vs1) => vs1.label)]);
                    },
                ),
                hydrateForEach(
                    (vs: ForeachTextItemViewState) => vs.tags,
                    'label',
                    'S0/0/1',
                    (vs1: TagOfForeachTextItemViewState) => [
                        adoptElement('S0/0/1', { class: da((vs1) => vs1.color) }, [
                            adoptText('S0/0/1', (vs1) => vs1.label),
                        ]),
                    ],
                    (vs1: TagOfForeachTextItemViewState) => {
                        return e('b', { class: da((vs1) => vs1.color) }, [dt((vs1) => vs1.label)]);
                    },
                ),
                hydrateForEach(
                    (vs: ForeachTextItemViewState) => vs.tags,
                    'label',
                    'S0/0/2',
                    (vs1: TagOfForeachTextItemViewState) => [
                        adoptElement('S0/0/2', {}, [
                            adoptText('S3/0', (vs1) => vs1.color),
                            adoptText('S0/0/2', (vs1) => `${vs1.label} is `, undefined, 0),
                        ]),
                    ],
                    (vs1: TagOfForeachTextItemViewState) => {
                        return e('p', {}, [
                            dt((vs1) => `${vs1.label} is `),
                            e('i', {}, [dt((vs1) => vs1.color)]),
                        ]);
                    },
                ),
            ]),
        ) as ForeachTextItemElement;
    return [refManager.getPublicAPI() as ForeachTextItemElementRefs, render];
}
