import {
    JayElement,
    RenderElement,
    ReferencesManager,
    rejected,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptElement,
} from '@jay-framework/runtime';

export interface AsyncRejectedOnlyViewState {
    p1: Promise<string>;
}

export interface AsyncRejectedOnlyElementRefs {}

export type AsyncRejectedOnlySlowViewState = {};
export type AsyncRejectedOnlyFastViewState = AsyncRejectedOnlyViewState;
export type AsyncRejectedOnlyInteractiveViewState = AsyncRejectedOnlyViewState;

export type AsyncRejectedOnlyElement = JayElement<
    AsyncRejectedOnlyViewState,
    AsyncRejectedOnlyElementRefs
>;
export type AsyncRejectedOnlyElementRender = RenderElement<
    AsyncRejectedOnlyViewState,
    AsyncRejectedOnlyElementRefs,
    AsyncRejectedOnlyElement
>;
export type AsyncRejectedOnlyElementPreRender = [
    AsyncRejectedOnlyElementRefs,
    AsyncRejectedOnlyElementRender,
];
export type AsyncRejectedOnlyContract = JayContract<
    AsyncRejectedOnlyViewState,
    AsyncRejectedOnlyElementRefs,
    AsyncRejectedOnlySlowViewState,
    AsyncRejectedOnlyFastViewState,
    AsyncRejectedOnlyInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): AsyncRejectedOnlyElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: AsyncRejectedOnlyViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, []),
        ) as AsyncRejectedOnlyElement;
    return [refManager.getPublicAPI() as AsyncRejectedOnlyElementRefs, render];
}
