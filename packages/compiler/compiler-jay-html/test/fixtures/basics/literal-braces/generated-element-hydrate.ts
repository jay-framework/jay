import {
    JayElement,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
} from '@jay-framework/runtime';

export interface LiteralBracesViewState {
    name: string;
}

export interface LiteralBracesElementRefs {}

export type LiteralBracesSlowViewState = {};

export type LiteralBracesFastViewState = Pick<LiteralBracesViewState, 'name'>;

export type LiteralBracesInteractiveViewState = Pick<LiteralBracesViewState, 'name'>;

export type LiteralBracesElement = JayElement<LiteralBracesViewState, LiteralBracesElementRefs>;
export type LiteralBracesElementRender = RenderElement<
    LiteralBracesViewState,
    LiteralBracesElementRefs,
    LiteralBracesElement
>;
export type LiteralBracesElementPreRender = [LiteralBracesElementRefs, LiteralBracesElementRender];
export type LiteralBracesContract = JayContract<
    LiteralBracesViewState,
    LiteralBracesElementRefs,
    LiteralBracesSlowViewState,
    LiteralBracesFastViewState,
    LiteralBracesInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): LiteralBracesElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: LiteralBracesViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText((vs) => `\u007Bx\u007D and ${vs.name}`, 'S0/0/2'),
                adoptText((vs) => `$\u007Bx\u007D ${vs.name}`, 'S0/0/3'),
            ]),
        ) as LiteralBracesElement;
    return [refManager.getPublicAPI() as LiteralBracesElementRefs, render];
}
