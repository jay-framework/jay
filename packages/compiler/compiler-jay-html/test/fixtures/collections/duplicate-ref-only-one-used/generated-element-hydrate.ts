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
    adoptElement,
    hydrateForEach,
    adoptDynamicElement,
} from '@jay-framework/runtime';
import {
    DuplicateRefHeadlessViewState,
    DuplicateRefHeadlessRefs,
    Filter1OfDuplicateRefHeadlessViewState,
    RangeOfFilter1OfDuplicateRefHeadlessViewState,
    Filter2OfDuplicateRefHeadlessViewState,
    CategoryOfFilter2OfDuplicateRefHeadlessViewState,
} from '../../contracts/duplicate-ref-headless/duplicate-ref-headless.jay-contract';

export interface DuplicateRefOnlyOneUsedViewState {
    filters?: DuplicateRefHeadlessViewState;
    title: string;
}

export interface DuplicateRefOnlyOneUsedElementRefs {
    filters: DuplicateRefHeadlessRefs;
}

export type DuplicateRefOnlyOneUsedSlowViewState = {};
export type DuplicateRefOnlyOneUsedFastViewState = DuplicateRefOnlyOneUsedViewState;
export type DuplicateRefOnlyOneUsedInteractiveViewState = DuplicateRefOnlyOneUsedViewState;

export type DuplicateRefOnlyOneUsedElement = JayElement<
    DuplicateRefOnlyOneUsedViewState,
    DuplicateRefOnlyOneUsedElementRefs
>;
export type DuplicateRefOnlyOneUsedElementRender = RenderElement<
    DuplicateRefOnlyOneUsedViewState,
    DuplicateRefOnlyOneUsedElementRefs,
    DuplicateRefOnlyOneUsedElement
>;
export type DuplicateRefOnlyOneUsedElementPreRender = [
    DuplicateRefOnlyOneUsedElementRefs,
    DuplicateRefOnlyOneUsedElementRender,
];
export type DuplicateRefOnlyOneUsedContract = JayContract<
    DuplicateRefOnlyOneUsedViewState,
    DuplicateRefOnlyOneUsedElementRefs,
    DuplicateRefOnlyOneUsedSlowViewState,
    DuplicateRefOnlyOneUsedFastViewState,
    DuplicateRefOnlyOneUsedInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): DuplicateRefOnlyOneUsedElementPreRender {
    const [rangesRefManager, [refIsSelected2]] = ReferencesManager.for(
        options,
        [],
        ['isSelected'],
        [],
        [],
    );
    const [filter1RefManager, []] = ReferencesManager.for(options, [], [], [], [], {
        ranges: rangesRefManager,
    });
    const [categoriesRefManager, [refIsSelected]] = ReferencesManager.for(
        options,
        [],
        ['isSelected'],
        [],
        [],
    );
    const [filter2RefManager, []] = ReferencesManager.for(options, [], [], [], [], {
        categories: categoriesRefManager,
    });
    const [filtersRefManager, []] = ReferencesManager.for(options, [], [], [], [], {
        filter1: filter1RefManager,
        filter2: filter2RefManager,
    });
    const [refManager, []] = ReferencesManager.for(options, [], [], [], [], {
        filters: filtersRefManager,
    });
    const create_S0_0_1 = (
        vs1: CategoryOfFilter2OfDuplicateRefHeadlessViewState,
    ): BaseJayElement<CategoryOfFilter2OfDuplicateRefHeadlessViewState> =>
        e('div', {}, [
            e('span', {}, [dt((vs1) => vs1.name)]),
            e('input', { type: 'checkbox' }, [], refIsSelected()),
        ]);
    const render = (viewState: DuplicateRefOnlyOneUsedViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptText((vs) => vs.title, 'S0/0/0'),
                hydrateForEach(
                    (vs: DuplicateRefOnlyOneUsedViewState) => vs.filters?.filter2?.categories,
                    'id',
                    'S0/0/1',
                    (vs1: CategoryOfFilter2OfDuplicateRefHeadlessViewState) => [
                        adoptText((vs1) => vs1.name, 'S1/0'),
                        adoptElement('S1/1', {}, [], refIsSelected()),
                    ],
                    create_S0_0_1,
                ),
            ]),
        ) as DuplicateRefOnlyOneUsedElement;
    return [refManager.getPublicAPI() as DuplicateRefOnlyOneUsedElementRefs, render];
}
