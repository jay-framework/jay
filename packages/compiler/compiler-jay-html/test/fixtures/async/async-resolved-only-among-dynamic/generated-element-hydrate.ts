import {
    BaseJayElement,
    JayElement,
    element as e,
    RenderElement,
    ReferencesManager,
    resolved,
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

export interface AsyncResolvedOnlyAmongDynamicViewState {
    s1: string;
    flag: boolean;
    p1: Promise<string>;
}

export interface AsyncResolvedOnlyAmongDynamicElementRefs {}

export type AsyncResolvedOnlyAmongDynamicSlowViewState = {};
export type AsyncResolvedOnlyAmongDynamicFastViewState = AsyncResolvedOnlyAmongDynamicViewState;
export type AsyncResolvedOnlyAmongDynamicInteractiveViewState =
    AsyncResolvedOnlyAmongDynamicViewState;

export type AsyncResolvedOnlyAmongDynamicElement = JayElement<
    AsyncResolvedOnlyAmongDynamicViewState,
    AsyncResolvedOnlyAmongDynamicElementRefs
>;
export type AsyncResolvedOnlyAmongDynamicElementRender = RenderElement<
    AsyncResolvedOnlyAmongDynamicViewState,
    AsyncResolvedOnlyAmongDynamicElementRefs,
    AsyncResolvedOnlyAmongDynamicElement
>;
export type AsyncResolvedOnlyAmongDynamicElementPreRender = [
    AsyncResolvedOnlyAmongDynamicElementRefs,
    AsyncResolvedOnlyAmongDynamicElementRender,
];
export type AsyncResolvedOnlyAmongDynamicContract = JayContract<
    AsyncResolvedOnlyAmongDynamicViewState,
    AsyncResolvedOnlyAmongDynamicElementRefs,
    AsyncResolvedOnlyAmongDynamicSlowViewState,
    AsyncResolvedOnlyAmongDynamicFastViewState,
    AsyncResolvedOnlyAmongDynamicInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): AsyncResolvedOnlyAmongDynamicElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S0_0_0_0 = (): BaseJayElement<AsyncResolvedOnlyAmongDynamicViewState> =>
        e('b', {}, ['F']);
    const render = (viewState: AsyncResolvedOnlyAmongDynamicViewState) =>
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
        ) as AsyncResolvedOnlyAmongDynamicElement;
    return [refManager.getPublicAPI() as AsyncResolvedOnlyAmongDynamicElementRefs, render];
}
