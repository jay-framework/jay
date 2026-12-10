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

export function render(options?: RenderElementOptions): HtmlContentSlowBindingElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: HtmlContentSlowBindingViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', {}, [
                e('article', {}, [dh((vs) => vs.body)]),
                e('p', {}, [dt((vs) => `Count: ${vs.count}`)]),
            ]),
        ) as HtmlContentSlowBindingElement;
    return [refManager.getPublicAPI() as HtmlContentSlowBindingElementRefs, render];
}
