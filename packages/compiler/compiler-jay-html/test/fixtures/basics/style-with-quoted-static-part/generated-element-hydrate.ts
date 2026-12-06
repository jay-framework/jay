import {
    JayElement,
    dynamicProperty as dp,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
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

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): StyleWithQuotedStaticPartElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: StyleWithQuotedStaticPartViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement(
                'S0/0',
                { style: { fontFamily: "'Open Sans'", color: dp((vs) => vs.title) } },
                [adoptText((vs) => vs.title, 'S0/0')],
            ),
        ) as StyleWithQuotedStaticPartElement;
    return [refManager.getPublicAPI() as StyleWithQuotedStaticPartElementRefs, render];
}
