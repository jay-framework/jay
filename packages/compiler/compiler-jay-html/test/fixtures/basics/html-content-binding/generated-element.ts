import {
    JayElement,
    element as e,
    dynamicText as dt,
    type HtmlContent,
    dynamicHtml as dh,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
} from '@jay-framework/runtime';

export interface HtmlContentBindingViewState {
    title: string;
    richContent: HtmlContent;
}

export interface HtmlContentBindingElementRefs {}

export type HtmlContentBindingSlowViewState = {};
export type HtmlContentBindingFastViewState = HtmlContentBindingViewState;
export type HtmlContentBindingInteractiveViewState = HtmlContentBindingViewState;

export type HtmlContentBindingElement = JayElement<
    HtmlContentBindingViewState,
    HtmlContentBindingElementRefs
>;
export type HtmlContentBindingElementRender = RenderElement<
    HtmlContentBindingViewState,
    HtmlContentBindingElementRefs,
    HtmlContentBindingElement
>;
export type HtmlContentBindingElementPreRender = [
    HtmlContentBindingElementRefs,
    HtmlContentBindingElementRender,
];
export type HtmlContentBindingContract = JayContract<
    HtmlContentBindingViewState,
    HtmlContentBindingElementRefs,
    HtmlContentBindingSlowViewState,
    HtmlContentBindingFastViewState,
    HtmlContentBindingInteractiveViewState
>;

export function render(options?: RenderElementOptions): HtmlContentBindingElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: HtmlContentBindingViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', {}, [
                e('h1', {}, [dt((vs) => vs.title)]),
                e('div', { class: 'content' }, [dh((vs) => vs.richContent)]),
            ]),
        ) as HtmlContentBindingElement;
    return [refManager.getPublicAPI() as HtmlContentBindingElementRefs, render];
}
