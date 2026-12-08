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

export function render(options?: RenderElementOptions): JayMarkdownStrippedElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: JayMarkdownStrippedViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', {}, [
                e('main', {}, [e('h1', {}, [dt((vs) => vs.title)])]),
                e('aside', {}, ['Author bio']),
                e('aside', {}, ['Ad']),
            ]),
        ) as JayMarkdownStrippedElement;
    return [refManager.getPublicAPI() as JayMarkdownStrippedElementRefs, render];
}
