import {
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
} from '@jay-framework/runtime';

export interface InvalidStyleBindingViewState {
    title: string;
}

export interface InvalidStyleBindingElementRefs {}

export type InvalidStyleBindingSlowViewState = {};
export type InvalidStyleBindingFastViewState = InvalidStyleBindingViewState;
export type InvalidStyleBindingInteractiveViewState = InvalidStyleBindingViewState;

export type InvalidStyleBindingElement = JayElement<
    InvalidStyleBindingViewState,
    InvalidStyleBindingElementRefs
>;
export type InvalidStyleBindingElementRender = RenderElement<
    InvalidStyleBindingViewState,
    InvalidStyleBindingElementRefs,
    InvalidStyleBindingElement
>;
export type InvalidStyleBindingElementPreRender = [
    InvalidStyleBindingElementRefs,
    InvalidStyleBindingElementRender,
];
export type InvalidStyleBindingContract = JayContract<
    InvalidStyleBindingViewState,
    InvalidStyleBindingElementRefs,
    InvalidStyleBindingSlowViewState,
    InvalidStyleBindingFastViewState,
    InvalidStyleBindingInteractiveViewState
>;

export function render(options?: RenderElementOptions): InvalidStyleBindingElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: InvalidStyleBindingViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', {}, [dt((vs) => vs.title)]),
        ) as InvalidStyleBindingElement;
    return [refManager.getPublicAPI() as InvalidStyleBindingElementRefs, render];
}
