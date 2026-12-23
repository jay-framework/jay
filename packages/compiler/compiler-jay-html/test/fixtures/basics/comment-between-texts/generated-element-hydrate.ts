import {
    BaseJayElement,
    JayElement,
    element as e,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
    STATIC,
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

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): CommentBetweenTextsElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S0_0_0_0 = (): BaseJayElement<CommentBetweenTextsViewState> => e('b', {}, ['B']);
    const create_S0_0_1_0 = (): BaseJayElement<CommentBetweenTextsViewState> => e('em', {}, ['B']);
    const render = (viewState: CommentBetweenTextsViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptDynamicElement('S0/0/0', {}, [
                    adoptText((vs) => `head ${vs.label} `, 'S0/0/0/t0'),
                    hydrateConditional(
                        (vs) => vs.flag,
                        () => adoptElement('S0/0/0/0', {}, []),
                        create_S0_0_0_0,
                        'S0/0/0/0',
                    ),
                ]),
                adoptDynamicElement('S0/0/1', {}, [
                    STATIC,
                    hydrateConditional(
                        (vs) => vs.flag,
                        () => adoptElement('S0/0/1/0', {}, []),
                        create_S0_0_1_0,
                        'S0/0/1/0',
                    ),
                    STATIC,
                ]),
                adoptText((vs) => `${vs.label}${vs.extra}`, 'S0/0/2'),
            ]),
        ) as CommentBetweenTextsElement;
    return [refManager.getPublicAPI() as CommentBetweenTextsElementRefs, render];
}
