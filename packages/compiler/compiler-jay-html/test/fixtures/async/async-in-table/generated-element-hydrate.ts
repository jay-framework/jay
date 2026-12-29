import {
    JayElement,
    svgElement as svg,
    RenderElement,
    ReferencesManager,
    svgDynamicElement as dsvg,
    resolved,
    pending,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptElement,
} from '@jay-framework/runtime';

export interface AsyncInTableViewState {
    rows: Promise<string>;
    cells: Promise<string>;
    note: Promise<string>;
    choice: Promise<string>;
    label: Promise<string>;
}

export interface AsyncInTableElementRefs {}

export type AsyncInTableSlowViewState = {};
export type AsyncInTableFastViewState = AsyncInTableViewState;
export type AsyncInTableInteractiveViewState = AsyncInTableViewState;

export type AsyncInTableElement = JayElement<AsyncInTableViewState, AsyncInTableElementRefs>;
export type AsyncInTableElementRender = RenderElement<
    AsyncInTableViewState,
    AsyncInTableElementRefs,
    AsyncInTableElement
>;
export type AsyncInTableElementPreRender = [AsyncInTableElementRefs, AsyncInTableElementRender];
export type AsyncInTableContract = JayContract<
    AsyncInTableViewState,
    AsyncInTableElementRefs,
    AsyncInTableSlowViewState,
    AsyncInTableFastViewState,
    AsyncInTableInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): AsyncInTableElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: AsyncInTableViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, []),
        ) as AsyncInTableElement;
    return [refManager.getPublicAPI() as AsyncInTableElementRefs, render];
}
