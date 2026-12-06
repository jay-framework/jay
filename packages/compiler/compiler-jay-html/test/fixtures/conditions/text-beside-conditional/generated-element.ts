import {
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    conditional as c,
    dynamicElement as de,
    forEach,
    ConstructContext,
    RenderElementOptions,
    JayContract,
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

export function render(options?: RenderElementOptions): TextBesideConditionalElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: TextBesideConditionalViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            de('div', {}, [
                de('section', {}, [
                    e('span', {}, [dt((vs) => vs.title)]),
                    dt((vs) => ` plain ${vs.title} `),
                    c(
                        (vs) => vs.flag,
                        () => e('i', {}, ['!']),
                    ),
                    ' static tail',
                ]),
                forEach(
                    (vs: TextBesideConditionalViewState) => vs.tags,
                    (vs1: TagOfTextBesideConditionalViewState) => {
                        return de('p', {}, [
                            dt(
                                (
                                    vs1: TagOfTextBesideConditionalViewState,
                                    _p1: TextBesideConditionalViewState,
                                ) => `${vs1.label} of ${_p1.title} `,
                            ),
                            c(
                                (
                                    vs1: TagOfTextBesideConditionalViewState,
                                    _p1: TextBesideConditionalViewState,
                                ) => _p1.flag,
                                () => e('i', {}, ['!']),
                            ),
                        ]);
                    },
                    'label',
                    true,
                ),
            ]),
        ) as TextBesideConditionalElement;
    return [refManager.getPublicAPI() as TextBesideConditionalElementRefs, render];
}
