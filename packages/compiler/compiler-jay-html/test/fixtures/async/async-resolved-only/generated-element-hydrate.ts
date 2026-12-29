import {
    JayElement,
    RenderElement,
    ReferencesManager,
    resolved,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptElement,
} from '@jay-framework/runtime';

export interface AsyncResolvedOnlyViewState {
    p1: Promise<string>;
}

export interface AsyncResolvedOnlyElementRefs {}

export type AsyncResolvedOnlySlowViewState = {};
export type AsyncResolvedOnlyFastViewState = AsyncResolvedOnlyViewState;
export type AsyncResolvedOnlyInteractiveViewState = AsyncResolvedOnlyViewState;

export type AsyncResolvedOnlyElement = JayElement<
    AsyncResolvedOnlyViewState,
    AsyncResolvedOnlyElementRefs
>;
export type AsyncResolvedOnlyElementRender = RenderElement<
    AsyncResolvedOnlyViewState,
    AsyncResolvedOnlyElementRefs,
    AsyncResolvedOnlyElement
>;
export type AsyncResolvedOnlyElementPreRender = [
    AsyncResolvedOnlyElementRefs,
    AsyncResolvedOnlyElementRender,
];
export type AsyncResolvedOnlyContract = JayContract<
    AsyncResolvedOnlyViewState,
    AsyncResolvedOnlyElementRefs,
    AsyncResolvedOnlySlowViewState,
    AsyncResolvedOnlyFastViewState,
    AsyncResolvedOnlyInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): AsyncResolvedOnlyElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: AsyncResolvedOnlyViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, []),
        ) as AsyncResolvedOnlyElement;
    return [refManager.getPublicAPI() as AsyncResolvedOnlyElementRefs, render];
}
