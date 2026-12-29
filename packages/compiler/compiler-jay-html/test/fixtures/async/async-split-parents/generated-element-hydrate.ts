import {
    JayElement,
    RenderElement,
    ReferencesManager,
    resolved,
    pending,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptElement,
} from '@jay-framework/runtime';

export interface AsyncSplitParentsViewState {
    p1: Promise<string>;
}

export interface AsyncSplitParentsElementRefs {}

export type AsyncSplitParentsSlowViewState = {};
export type AsyncSplitParentsFastViewState = AsyncSplitParentsViewState;
export type AsyncSplitParentsInteractiveViewState = AsyncSplitParentsViewState;

export type AsyncSplitParentsElement = JayElement<
    AsyncSplitParentsViewState,
    AsyncSplitParentsElementRefs
>;
export type AsyncSplitParentsElementRender = RenderElement<
    AsyncSplitParentsViewState,
    AsyncSplitParentsElementRefs,
    AsyncSplitParentsElement
>;
export type AsyncSplitParentsElementPreRender = [
    AsyncSplitParentsElementRefs,
    AsyncSplitParentsElementRender,
];
export type AsyncSplitParentsContract = JayContract<
    AsyncSplitParentsViewState,
    AsyncSplitParentsElementRefs,
    AsyncSplitParentsSlowViewState,
    AsyncSplitParentsFastViewState,
    AsyncSplitParentsInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): AsyncSplitParentsElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: AsyncSplitParentsViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, []),
        ) as AsyncSplitParentsElement;
    return [refManager.getPublicAPI() as AsyncSplitParentsElementRefs, render];
}
