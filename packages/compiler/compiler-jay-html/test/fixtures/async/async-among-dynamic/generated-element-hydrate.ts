import {
    BaseJayElement,
    JayElement,
    element as e,
    RenderElement,
    ReferencesManager,
    resolved,
    pending,
    rejected,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
    STATIC,
} from '@jay-framework/runtime';

export interface AsyncAmongDynamicViewState {
    s1: string;
    flag: boolean;
    p1: Promise<string>;
}

export interface AsyncAmongDynamicElementRefs {}

export type AsyncAmongDynamicSlowViewState = {};
export type AsyncAmongDynamicFastViewState = AsyncAmongDynamicViewState;
export type AsyncAmongDynamicInteractiveViewState = AsyncAmongDynamicViewState;

export type AsyncAmongDynamicElement = JayElement<
    AsyncAmongDynamicViewState,
    AsyncAmongDynamicElementRefs
>;
export type AsyncAmongDynamicElementRender = RenderElement<
    AsyncAmongDynamicViewState,
    AsyncAmongDynamicElementRefs,
    AsyncAmongDynamicElement
>;
export type AsyncAmongDynamicElementPreRender = [
    AsyncAmongDynamicElementRefs,
    AsyncAmongDynamicElementRender,
];
export type AsyncAmongDynamicContract = JayContract<
    AsyncAmongDynamicViewState,
    AsyncAmongDynamicElementRefs,
    AsyncAmongDynamicSlowViewState,
    AsyncAmongDynamicFastViewState,
    AsyncAmongDynamicInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): AsyncAmongDynamicElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S0_0_0_0 = (): BaseJayElement<AsyncAmongDynamicViewState> => e('b', {}, ['F']);
    const render = (viewState: AsyncAmongDynamicViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptDynamicElement('S0/0/0', {}, [
                    hydrateConditional(
                        (vs) => vs.flag,
                        () => adoptElement('S0/0/0/0', {}, []),
                        create_S0_0_0_0,
                        'S0/0/0/0',
                    ),
                    STATIC,
                    adoptText((vs) => ` tail ${vs.s1} `, 'S0/0/0/t0'),
                ]),
            ]),
        ) as AsyncAmongDynamicElement;
    return [refManager.getPublicAPI() as AsyncAmongDynamicElementRefs, render];
}
