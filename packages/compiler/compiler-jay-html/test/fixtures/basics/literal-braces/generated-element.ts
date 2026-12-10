import {
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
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

export function render(options?: RenderElementOptions): LiteralBracesElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: LiteralBracesViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', {}, [
                e('p', { class: 'static' }, ['a \u007B b \u007D c']),
                e('p', { class: 'inline-code' }, [
                    'use ',
                    e('code', {}, ['\u007Btitle\u007D']),
                    ' to bind',
                ]),
                e('p', { class: 'named' }, [dt((vs) => `\u007Bx\u007D and ${vs.name}`)]),
                e('p', { class: 'dollar' }, [dt((vs) => `$\u007Bx\u007D ${vs.name}`)]),
            ]),
        ) as LiteralBracesElement;
    return [refManager.getPublicAPI() as LiteralBracesElementRefs, render];
}
