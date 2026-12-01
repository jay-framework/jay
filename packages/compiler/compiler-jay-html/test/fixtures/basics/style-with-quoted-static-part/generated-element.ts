import {
    JayElement,
    element as e,
    dynamicText as dt,
    dynamicProperty as dp,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
} from '@jay-framework/runtime';

export interface StyleWithQuotedStaticPartViewState {
    title: string;
}

export interface StyleWithQuotedStaticPartElementRefs {}

export type StyleWithQuotedStaticPartSlowViewState = {};
export type StyleWithQuotedStaticPartFastViewState = StyleWithQuotedStaticPartViewState;
export type StyleWithQuotedStaticPartInteractiveViewState = StyleWithQuotedStaticPartViewState;

export type StyleWithQuotedStaticPartElement = JayElement<
    StyleWithQuotedStaticPartViewState,
    StyleWithQuotedStaticPartElementRefs
>;
export type StyleWithQuotedStaticPartElementRender = RenderElement<
    StyleWithQuotedStaticPartViewState,
    StyleWithQuotedStaticPartElementRefs,
    StyleWithQuotedStaticPartElement
>;
export type StyleWithQuotedStaticPartElementPreRender = [
    StyleWithQuotedStaticPartElementRefs,
    StyleWithQuotedStaticPartElementRender,
];
export type StyleWithQuotedStaticPartContract = JayContract<
    StyleWithQuotedStaticPartViewState,
    StyleWithQuotedStaticPartElementRefs,
    StyleWithQuotedStaticPartSlowViewState,
    StyleWithQuotedStaticPartFastViewState,
    StyleWithQuotedStaticPartInteractiveViewState
>;

export function render(options?: RenderElementOptions): StyleWithQuotedStaticPartElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: StyleWithQuotedStaticPartViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', { style: { fontFamily: "'Open Sans'", color: dp((vs) => vs.title) } }, [
                dt((vs) => vs.title),
            ]),
        ) as StyleWithQuotedStaticPartElement;
    return [refManager.getPublicAPI() as StyleWithQuotedStaticPartElementRefs, render];
}
