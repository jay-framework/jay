import {
    JayElement,
    element as e,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
    STATIC,
} from '@jay-framework/runtime';

export interface PhaseAwareConditionalsViewState {
    slowFlag: boolean;
    fastFlag: boolean;
    interactiveFlag: boolean;
}

export interface PhaseAwareConditionalsElementRefs {}

export type PhaseAwareConditionalsSlowViewState = Pick<PhaseAwareConditionalsViewState, 'slowFlag'>;

export type PhaseAwareConditionalsFastViewState = Pick<
    PhaseAwareConditionalsViewState,
    'fastFlag' | 'interactiveFlag'
>;

export type PhaseAwareConditionalsInteractiveViewState = Pick<
    PhaseAwareConditionalsViewState,
    'interactiveFlag'
>;

export type PhaseAwareConditionalsElement = JayElement<
    PhaseAwareConditionalsViewState,
    PhaseAwareConditionalsElementRefs
>;
export type PhaseAwareConditionalsElementRender = RenderElement<
    PhaseAwareConditionalsViewState,
    PhaseAwareConditionalsElementRefs,
    PhaseAwareConditionalsElement
>;
export type PhaseAwareConditionalsElementPreRender = [
    PhaseAwareConditionalsElementRefs,
    PhaseAwareConditionalsElementRender,
];
export type PhaseAwareConditionalsContract = JayContract<
    PhaseAwareConditionalsViewState,
    PhaseAwareConditionalsElementRefs,
    PhaseAwareConditionalsSlowViewState,
    PhaseAwareConditionalsFastViewState,
    PhaseAwareConditionalsInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): PhaseAwareConditionalsElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: PhaseAwareConditionalsViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                viewState.slowFlag ? adoptElement('S0/0/0', {}, []) : STATIC,
                viewState.fastFlag ? adoptElement('S0/0/1', {}, []) : STATIC,
                hydrateConditional(
                    (vs) => vs.interactiveFlag,
                    () => adoptElement('S0/0/2', {}, []),
                    () => e('span', {}, ['Interactive']),
                    'S0/0/2',
                ),
                hydrateConditional(
                    (vs) => vs.interactiveFlag,
                    () => adoptElement('S0/0/3', {}, []),
                    () => e('span', {}, ['Mixed']),
                    'S0/0/3',
                ),
            ]),
        ) as PhaseAwareConditionalsElement;
    return [refManager.getPublicAPI() as PhaseAwareConditionalsElementRefs, render];
}
