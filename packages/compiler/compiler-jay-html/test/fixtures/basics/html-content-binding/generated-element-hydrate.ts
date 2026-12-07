import {
    JayElement,
    type HtmlContent,
    dynamicHtml as dh,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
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

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): HtmlContentBindingElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: HtmlContentBindingViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText((vs) => vs.title, 'S0/0/0'),
                adoptElement('S0/0/1', {}, [dh((vs) => vs.richContent)]),
            ]),
        ) as HtmlContentBindingElement;
    return [refManager.getPublicAPI() as HtmlContentBindingElementRefs, render];
}
