import {
    JayElement,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
} from '@jay-framework/runtime';

export interface JayMarkdownStrippedViewState {
    title: string;
}

export interface JayMarkdownStrippedElementRefs {}

export type JayMarkdownStrippedSlowViewState = {};
export type JayMarkdownStrippedFastViewState = JayMarkdownStrippedViewState;
export type JayMarkdownStrippedInteractiveViewState = JayMarkdownStrippedViewState;

export type JayMarkdownStrippedElement = JayElement<
    JayMarkdownStrippedViewState,
    JayMarkdownStrippedElementRefs
>;
export type JayMarkdownStrippedElementRender = RenderElement<
    JayMarkdownStrippedViewState,
    JayMarkdownStrippedElementRefs,
    JayMarkdownStrippedElement
>;
export type JayMarkdownStrippedElementPreRender = [
    JayMarkdownStrippedElementRefs,
    JayMarkdownStrippedElementRender,
];
export type JayMarkdownStrippedContract = JayContract<
    JayMarkdownStrippedViewState,
    JayMarkdownStrippedElementRefs,
    JayMarkdownStrippedSlowViewState,
    JayMarkdownStrippedFastViewState,
    JayMarkdownStrippedInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): JayMarkdownStrippedElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: JayMarkdownStrippedViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [adoptText((vs) => vs.title, 'S0/0/0/0')]),
        ) as JayMarkdownStrippedElement;
    return [refManager.getPublicAPI() as JayMarkdownStrippedElementRefs, render];
}
