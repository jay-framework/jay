import {
    BaseJayElement,
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    dynamicElement as de,
    forEach,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    hydrateForEach,
    adoptDynamicElement,
} from '@jay-framework/runtime';

export interface CellOfRowOfForeachParentBindingGrandparentViewState {
    id: string;
    label: string;
}

export interface RowOfForeachParentBindingGrandparentViewState {
    id: string;
    cells: Array<CellOfRowOfForeachParentBindingGrandparentViewState>;
}

export interface ForeachParentBindingGrandparentViewState {
    title: string;
    rows: Array<RowOfForeachParentBindingGrandparentViewState>;
}

export interface ForeachParentBindingGrandparentElementRefs {}

export type ForeachParentBindingGrandparentSlowViewState = {};
export type ForeachParentBindingGrandparentFastViewState = ForeachParentBindingGrandparentViewState;
export type ForeachParentBindingGrandparentInteractiveViewState =
    ForeachParentBindingGrandparentViewState;

export type ForeachParentBindingGrandparentElement = JayElement<
    ForeachParentBindingGrandparentViewState,
    ForeachParentBindingGrandparentElementRefs
>;
export type ForeachParentBindingGrandparentElementRender = RenderElement<
    ForeachParentBindingGrandparentViewState,
    ForeachParentBindingGrandparentElementRefs,
    ForeachParentBindingGrandparentElement
>;
export type ForeachParentBindingGrandparentElementPreRender = [
    ForeachParentBindingGrandparentElementRefs,
    ForeachParentBindingGrandparentElementRender,
];
export type ForeachParentBindingGrandparentContract = JayContract<
    ForeachParentBindingGrandparentViewState,
    ForeachParentBindingGrandparentElementRefs,
    ForeachParentBindingGrandparentSlowViewState,
    ForeachParentBindingGrandparentFastViewState,
    ForeachParentBindingGrandparentInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): ForeachParentBindingGrandparentElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S1_0 = (
        vs2: CellOfRowOfForeachParentBindingGrandparentViewState,
    ): BaseJayElement<CellOfRowOfForeachParentBindingGrandparentViewState> =>
        e('td', { class: 'cell' }, [
            dt(
                (
                    vs2: CellOfRowOfForeachParentBindingGrandparentViewState,
                    _p1: RowOfForeachParentBindingGrandparentViewState,
                    _p2: ForeachParentBindingGrandparentViewState,
                ) => _p2.title,
            ),
        ]);
    const create_S0_0_0 = (
        vs1: RowOfForeachParentBindingGrandparentViewState,
    ): BaseJayElement<RowOfForeachParentBindingGrandparentViewState> =>
        de('tr', {}, [
            forEach(
                (vs1: RowOfForeachParentBindingGrandparentViewState) => vs1.cells,
                create_S1_0,
                'id',
                true,
            ),
        ]);
    const render = (viewState: ForeachParentBindingGrandparentViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                hydrateForEach(
                    (vs: ForeachParentBindingGrandparentViewState) => vs.rows,
                    'id',
                    'S0/0/0',
                    (vs1: RowOfForeachParentBindingGrandparentViewState) => [
                        adoptDynamicElement('S0/0/0', {}, [
                            hydrateForEach(
                                (vs1: RowOfForeachParentBindingGrandparentViewState) => vs1.cells,
                                'id',
                                'S1/0',
                                (vs2: CellOfRowOfForeachParentBindingGrandparentViewState) => [
                                    adoptText(
                                        (
                                            vs2: CellOfRowOfForeachParentBindingGrandparentViewState,
                                            _p1: RowOfForeachParentBindingGrandparentViewState,
                                            _p2: ForeachParentBindingGrandparentViewState,
                                        ) => _p2.title,
                                        'S1/0',
                                    ),
                                ],
                                create_S1_0,
                                true,
                            ),
                        ]),
                    ],
                    create_S0_0_0,
                    true,
                ),
            ]),
        ) as ForeachParentBindingGrandparentElement;
    return [refManager.getPublicAPI() as ForeachParentBindingGrandparentElementRefs, render];
}
