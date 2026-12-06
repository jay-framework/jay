import {
    JayElement,
    element as e,
    dynamicText as dt,
    dynamicAttribute as da,
    RenderElement,
    ReferencesManager,
    dynamicElement as de,
    forEach,
    ConstructContext,
    RenderElementOptions,
    JayContract,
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

export function render(options?: RenderElementOptions): ForeachTextItemElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: ForeachTextItemViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            de('div', {}, [
                forEach(
                    (vs: ForeachTextItemViewState) => vs.tags,
                    (vs1: TagOfForeachTextItemViewState) => {
                        return e('span', {}, [dt((vs1) => vs1.label)]);
                    },
                    'label',
                ),
                forEach(
                    (vs: ForeachTextItemViewState) => vs.tags,
                    (vs1: TagOfForeachTextItemViewState) => {
                        return e('b', { class: da((vs1) => vs1.color) }, [dt((vs1) => vs1.label)]);
                    },
                    'label',
                ),
                forEach(
                    (vs: ForeachTextItemViewState) => vs.tags,
                    (vs1: TagOfForeachTextItemViewState) => {
                        return e('p', {}, [
                            dt((vs1) => `${vs1.label} is `),
                            e('i', {}, [dt((vs1) => vs1.color)]),
                        ]);
                    },
                    'label',
                ),
            ]),
        ) as ForeachTextItemElement;
    return [refManager.getPublicAPI() as ForeachTextItemElementRefs, render];
}
