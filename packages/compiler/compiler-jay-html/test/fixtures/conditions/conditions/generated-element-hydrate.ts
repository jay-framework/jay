import {
    BaseJayElement,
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
    const create_S0_0_0 = (): BaseJayElement<ConditionsViewState> =>
        e('div', { style: { cssText: 'color:red' } }, [dt((vs) => vs.text1)]);
    const create_S0_0_1 = (): BaseJayElement<ConditionsViewState> =>
        e('div', { style: { cssText: 'color:green' } }, [dt((vs) => vs.text2)]);
    const render = (viewState: ConditionsViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                hydrateConditional(
                    (vs) => vs.cond,
                    () => adoptText((vs) => vs.text1, 'S0/0/0'),
                    create_S0_0_0,
                    'S0/0/0',
                ),
                hydrateConditional(
                    (vs) => !vs.cond,
                    () => adoptText((vs) => vs.text2, 'S0/0/1'),
                    create_S0_0_1,
                    'S0/0/1',
                ),
            ]),
        ) as ConditionsElement;
    return [refManager.getPublicAPI() as ConditionsElementRefs, render];
}
