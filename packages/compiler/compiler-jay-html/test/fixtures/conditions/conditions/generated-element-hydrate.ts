import {
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    hydrateConditional,
    adoptDynamicElement,
} from '@jay-framework/runtime';

export interface ConditionsViewState {
    text1: string;
    text2: string;
    cond: boolean;
}

export interface ConditionsElementRefs {}

export type ConditionsSlowViewState = {};
export type ConditionsFastViewState = ConditionsViewState;
export type ConditionsInteractiveViewState = ConditionsViewState;

export type ConditionsElement = JayElement<ConditionsViewState, ConditionsElementRefs>;
export type ConditionsElementRender = RenderElement<
    ConditionsViewState,
    ConditionsElementRefs,
    ConditionsElement
>;
export type ConditionsElementPreRender = [ConditionsElementRefs, ConditionsElementRender];
export type ConditionsContract = JayContract<
    ConditionsViewState,
    ConditionsElementRefs,
    ConditionsSlowViewState,
    ConditionsFastViewState,
    ConditionsInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): ConditionsElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: ConditionsViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                hydrateConditional(
                    (vs) => vs.cond,
                    () => adoptText((vs) => vs.text1, 'S0/0/0'),
                    () => e('div', { style: { cssText: 'color:red' } }, [dt((vs) => vs.text1)]),
                    'S0/0/0',
                ),
                hydrateConditional(
                    (vs) => !vs.cond,
                    () => adoptText((vs) => vs.text2, 'S0/0/1'),
                    () => e('div', { style: { cssText: 'color:green' } }, [dt((vs) => vs.text2)]),
                    'S0/0/1',
                ),
            ]),
        ) as ConditionsElement;
    return [refManager.getPublicAPI() as ConditionsElementRefs, render];
}
