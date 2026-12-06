import {
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    HTMLElementProxy,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
} from '@jay-framework/runtime';

export interface ConditionsWithRefsViewState {
    text1: string;
    text2: string;
    cond: boolean;
}

export interface ConditionsWithRefsElementRefs {
    text1: HTMLElementProxy<ConditionsWithRefsViewState, HTMLDivElement>;
    text2: HTMLElementProxy<ConditionsWithRefsViewState, HTMLSpanElement>;
}

export type ConditionsWithRefsSlowViewState = {};
export type ConditionsWithRefsFastViewState = ConditionsWithRefsViewState;
export type ConditionsWithRefsInteractiveViewState = ConditionsWithRefsViewState;

export type ConditionsWithRefsElement = JayElement<
    ConditionsWithRefsViewState,
    ConditionsWithRefsElementRefs
>;
export type ConditionsWithRefsElementRender = RenderElement<
    ConditionsWithRefsViewState,
    ConditionsWithRefsElementRefs,
    ConditionsWithRefsElement
>;
export type ConditionsWithRefsElementPreRender = [
    ConditionsWithRefsElementRefs,
    ConditionsWithRefsElementRender,
];
export type ConditionsWithRefsContract = JayContract<
    ConditionsWithRefsViewState,
    ConditionsWithRefsElementRefs,
    ConditionsWithRefsSlowViewState,
    ConditionsWithRefsFastViewState,
    ConditionsWithRefsInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): ConditionsWithRefsElementPreRender {
    const [refManager, [refText1, refText2]] = ReferencesManager.for(
        options,
        ['text1', 'text2'],
        [],
        [],
        [],
    );
    const render = (viewState: ConditionsWithRefsViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                hydrateConditional(
                    (vs) => vs.cond,
                    () =>
                        adoptElement(
                            'S0/0/0',
                            {},
                            [adoptText((vs) => vs.text1, 'S0/0/0')],
                            refText1(),
                        ),
                    () =>
                        e(
                            'div',
                            { style: { cssText: 'color:red' } },
                            [dt((vs) => vs.text1)],
                            refText1(),
                        ),
                    'S0/0/0',
                ),
                hydrateConditional(
                    (vs) => !vs.cond,
                    () =>
                        adoptElement('S0/0/1', {}, [
                            adoptElement(
                                'S0/0/1/0',
                                {},
                                [adoptText((vs) => vs.text2, 'S0/0/1/0')],
                                refText2(),
                            ),
                        ]),
                    () =>
                        e('div', { style: { cssText: 'color:green' } }, [
                            e('span', {}, [dt((vs) => vs.text2)], refText2()),
                        ]),
                    'S0/0/1',
                ),
            ]),
        ) as ConditionsWithRefsElement;
    return [refManager.getPublicAPI() as ConditionsWithRefsElementRefs, render];
}
