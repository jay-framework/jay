import {
    BaseJayElement,
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    conditional as c,
    dynamicElement as de,
    ConstructContext,
    HTMLElementProxy,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
} from '@jay-framework/runtime';

export interface HoistedNestedConditionalsViewState {
    panelOpen: boolean;
    tabOpen: boolean;
    hintOpen: boolean;
    title: string;
}

export interface HoistedNestedConditionalsElementRefs {
    close: HTMLElementProxy<HoistedNestedConditionalsViewState, HTMLButtonElement>;
}

export type HoistedNestedConditionalsSlowViewState = {};
export type HoistedNestedConditionalsFastViewState = HoistedNestedConditionalsViewState;
export type HoistedNestedConditionalsInteractiveViewState = HoistedNestedConditionalsViewState;

export type HoistedNestedConditionalsElement = JayElement<
    HoistedNestedConditionalsViewState,
    HoistedNestedConditionalsElementRefs
>;
export type HoistedNestedConditionalsElementRender = RenderElement<
    HoistedNestedConditionalsViewState,
    HoistedNestedConditionalsElementRefs,
    HoistedNestedConditionalsElement
>;
export type HoistedNestedConditionalsElementPreRender = [
    HoistedNestedConditionalsElementRefs,
    HoistedNestedConditionalsElementRender,
];
export type HoistedNestedConditionalsContract = JayContract<
    HoistedNestedConditionalsViewState,
    HoistedNestedConditionalsElementRefs,
    HoistedNestedConditionalsSlowViewState,
    HoistedNestedConditionalsFastViewState,
    HoistedNestedConditionalsInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): HoistedNestedConditionalsElementPreRender {
    const [refManager, [refClose]] = ReferencesManager.for(options, ['close'], [], [], []);
    const create_S0_0_0_1_1 = (): BaseJayElement<HoistedNestedConditionalsViewState> =>
        e('span', {}, [dt((vs) => vs.title)]);
    const create_S0_0_0_1 = (): BaseJayElement<HoistedNestedConditionalsViewState> =>
        de('section', {}, [
            e('button', {}, ['Close'], refClose()),
            c((vs) => vs.hintOpen, create_S0_0_0_1_1),
        ]);
    const create_S0_0_0 = (): BaseJayElement<HoistedNestedConditionalsViewState> =>
        de('div', {}, [e('h1', {}, ['Panel']), c((vs) => vs.tabOpen, create_S0_0_0_1)]);
    const render = (viewState: HoistedNestedConditionalsViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                hydrateConditional(
                    (vs) => vs.panelOpen,
                    () =>
                        adoptDynamicElement('S0/0/0', {}, [
                            adoptElement('S0/0/0/0', {}, []),
                            hydrateConditional(
                                (vs) => vs.tabOpen,
                                () =>
                                    adoptDynamicElement('S0/0/0/1', {}, [
                                        adoptElement('S0/0/0/1/0', {}, [], refClose()),
                                        hydrateConditional(
                                            (vs) => vs.hintOpen,
                                            () => adoptText((vs) => vs.title, 'S0/0/0/1/1'),
                                            create_S0_0_0_1_1,
                                            'S0/0/0/1/1',
                                        ),
                                    ]),
                                create_S0_0_0_1,
                                'S0/0/0/1',
                            ),
                        ]),
                    create_S0_0_0,
                    'S0/0/0',
                ),
            ]),
        ) as HoistedNestedConditionalsElement;
    return [refManager.getPublicAPI() as HoistedNestedConditionalsElementRefs, render];
}
