import {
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
} from '@jay-framework/runtime';

export interface CommentBetweenTextsViewState {
    flag: boolean;
    label: string;
    extra: string;
}

export interface CommentBetweenTextsElementRefs {}

export type CommentBetweenTextsSlowViewState = {};
export type CommentBetweenTextsFastViewState = CommentBetweenTextsViewState;
export type CommentBetweenTextsInteractiveViewState = CommentBetweenTextsViewState;

export type CommentBetweenTextsElement = JayElement<
    CommentBetweenTextsViewState,
    CommentBetweenTextsElementRefs
>;
export type CommentBetweenTextsElementRender = RenderElement<
    CommentBetweenTextsViewState,
    CommentBetweenTextsElementRefs,
    CommentBetweenTextsElement
>;
export type CommentBetweenTextsElementPreRender = [
    CommentBetweenTextsElementRefs,
    CommentBetweenTextsElementRender,
];
export type CommentBetweenTextsContract = JayContract<
    CommentBetweenTextsViewState,
    CommentBetweenTextsElementRefs,
    CommentBetweenTextsSlowViewState,
    CommentBetweenTextsFastViewState,
    CommentBetweenTextsInteractiveViewState
>;

export function render(options?: RenderElementOptions): CommentBetweenTextsElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: CommentBetweenTextsViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', {}, [
                de('p', {}, [
                    dt((vs) => `head ${vs.label} `),
                    c(
                        (vs) => vs.flag,
                        () => e('b', {}, ['B']),
                    ),
                ]),
                de('p', {}, [
                    'a b ',
                    c(
                        (vs) => vs.flag,
                        () => e('em', {}, ['B']),
                    ),
                    ' z',
                ]),
                e('span', {}, [dt((vs) => `${vs.label}${vs.extra}`)]),
            ]),
        ) as CommentBetweenTextsElement;
    return [refManager.getPublicAPI() as CommentBetweenTextsElementRefs, render];
}
