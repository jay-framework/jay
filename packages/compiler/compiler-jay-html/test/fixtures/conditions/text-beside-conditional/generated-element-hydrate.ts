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
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    hydrateConditional,
    hydrateForEach,
    adoptDynamicElement,
    STATIC,
} from '@jay-framework/runtime';

export interface TagOfTextBesideConditionalViewState {
    label: string;
}

export interface TextBesideConditionalViewState {
    flag: boolean;
    title: string;
    tags: Array<TagOfTextBesideConditionalViewState>;
}

export interface TextBesideConditionalElementRefs {}

export type TextBesideConditionalSlowViewState = {};
export type TextBesideConditionalFastViewState = TextBesideConditionalViewState;
export type TextBesideConditionalInteractiveViewState = TextBesideConditionalViewState;

export type TextBesideConditionalElement = JayElement<
    TextBesideConditionalViewState,
    TextBesideConditionalElementRefs
>;
export type TextBesideConditionalElementRender = RenderElement<
    TextBesideConditionalViewState,
    TextBesideConditionalElementRefs,
    TextBesideConditionalElement
>;
export type TextBesideConditionalElementPreRender = [
    TextBesideConditionalElementRefs,
    TextBesideConditionalElementRender,
];
export type TextBesideConditionalContract = JayContract<
    TextBesideConditionalViewState,
    TextBesideConditionalElementRefs,
    TextBesideConditionalSlowViewState,
    TextBesideConditionalFastViewState,
    TextBesideConditionalInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): TextBesideConditionalElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S0_0_0_1 = (): BaseJayElement<TextBesideConditionalViewState> => e('i', {}, ['!']);
    const create_S1_0 = (): BaseJayElement<TagOfTextBesideConditionalViewState> =>
        e('i', {}, ['!']);
    const create_S0_0_1 = (
        vs1: TagOfTextBesideConditionalViewState,
    ): BaseJayElement<TagOfTextBesideConditionalViewState> =>
        de('p', {}, [
            dt(
                (vs1: TagOfTextBesideConditionalViewState, _p1: TextBesideConditionalViewState) =>
                    `${vs1.label} of ${_p1.title} `,
            ),
            c(
                (vs1: TagOfTextBesideConditionalViewState, _p1: TextBesideConditionalViewState) =>
                    _p1.flag,
                create_S1_0,
            ),
        ]);
    const render = (viewState: TextBesideConditionalViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptDynamicElement('S0/0/0', {}, [
                    adoptText((vs) => vs.title, 'S0/0/0/0'),
                    adoptText((vs) => ` plain ${vs.title} `, 'S0/0/0/t0'),
                    hydrateConditional(
                        (vs) => vs.flag,
                        () => adoptElement('S0/0/0/1', {}, []),
                        create_S0_0_0_1,
                        'S0/0/0/1',
                    ),
                    STATIC,
                ]),
                hydrateForEach(
                    (vs: TextBesideConditionalViewState) => vs.tags,
                    'label',
                    'S0/0/1',
                    (vs1: TagOfTextBesideConditionalViewState) => [
                        adoptDynamicElement('S0/0/1', {}, [
                            adoptText(
                                (
                                    vs1: TagOfTextBesideConditionalViewState,
                                    _p1: TextBesideConditionalViewState,
                                ) => `${vs1.label} of ${_p1.title} `,
                                'S1/t0',
                            ),
                            hydrateConditional(
                                (
                                    vs1: TagOfTextBesideConditionalViewState,
                                    _p1: TextBesideConditionalViewState,
                                ) => _p1.flag,
                                () => adoptElement('S1/0', {}, []),
                                create_S1_0,
                                'S1/0',
                            ),
                        ]),
                    ],
                    create_S0_0_1,
                    true,
                ),
            ]),
        ) as TextBesideConditionalElement;
    return [refManager.getPublicAPI() as TextBesideConditionalElementRefs, render];
}
