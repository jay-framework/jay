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

export interface HtmlContentSlowBindingViewState {
    body: HtmlContent;
    count: number;
}

export interface HtmlContentSlowBindingElementRefs {}

export type HtmlContentSlowBindingSlowViewState = Pick<HtmlContentSlowBindingViewState, 'body'>;

export type HtmlContentSlowBindingFastViewState = Pick<HtmlContentSlowBindingViewState, 'count'>;

export type HtmlContentSlowBindingInteractiveViewState = Pick<
    HtmlContentSlowBindingViewState,
    'count'
>;

export type HtmlContentSlowBindingElement = JayElement<
    HtmlContentSlowBindingViewState,
    HtmlContentSlowBindingElementRefs
>;
export type HtmlContentSlowBindingElementRender = RenderElement<
    HtmlContentSlowBindingViewState,
    HtmlContentSlowBindingElementRefs,
    HtmlContentSlowBindingElement
>;
export type HtmlContentSlowBindingElementPreRender = [
    HtmlContentSlowBindingElementRefs,
    HtmlContentSlowBindingElementRender,
];
export type HtmlContentSlowBindingContract = JayContract<
    HtmlContentSlowBindingViewState,
    HtmlContentSlowBindingElementRefs,
    HtmlContentSlowBindingSlowViewState,
    HtmlContentSlowBindingFastViewState,
    HtmlContentSlowBindingInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): HtmlContentSlowBindingElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: HtmlContentSlowBindingViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [adoptText((vs) => `Count: ${vs.count}`, 'S0/0/1')]),
        ) as HtmlContentSlowBindingElement;
    return [refManager.getPublicAPI() as HtmlContentSlowBindingElementRefs, render];
}
