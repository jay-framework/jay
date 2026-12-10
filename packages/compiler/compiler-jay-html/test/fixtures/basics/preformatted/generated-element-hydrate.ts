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

export interface PreformattedViewState {
    sample: string;
    name: string;
    count: number;
}

export interface PreformattedElementRefs {}

export type PreformattedSlowViewState = {};

export type PreformattedFastViewState = Pick<PreformattedViewState, 'sample' | 'name' | 'count'>;

export type PreformattedInteractiveViewState = Pick<PreformattedViewState, 'name' | 'count'>;

export type PreformattedElement = JayElement<PreformattedViewState, PreformattedElementRefs>;
export type PreformattedElementRender = RenderElement<
    PreformattedViewState,
    PreformattedElementRefs,
    PreformattedElement
>;
export type PreformattedElementPreRender = [PreformattedElementRefs, PreformattedElementRender];
export type PreformattedContract = JayContract<
    PreformattedViewState,
    PreformattedElementRefs,
    PreformattedSlowViewState,
    PreformattedFastViewState,
    PreformattedInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): PreformattedElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: PreformattedViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText(
                    (vs) => `name: ${vs.name}\n \x20\x20\x20count: \x20${vs.count}`,
                    'S0/0/3',
                ),
                adoptText((vs) => vs.name, 'S0/0/4/2'),
            ]),
        ) as PreformattedElement;
    return [refManager.getPublicAPI() as PreformattedElementRefs, render];
}
