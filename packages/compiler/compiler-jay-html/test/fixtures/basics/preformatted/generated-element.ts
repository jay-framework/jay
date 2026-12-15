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

export interface PreformattedViewState {
    sample: string;
    name: string;
    count: number;
}

export interface PreformattedElementRefs {}

export type PreformattedSlowViewState = {};

export type PreformattedFastViewState = Pick<PreformattedViewState, 'sample' | 'name' | 'count'>;

export type PreformattedInteractiveViewState = Pick<PreformattedViewState, 'name' | 'count'>;

export type PreformattedElement = JayElement<PreformattedViewState, PreformattedElementRefs>;
export type PreformattedElementRender = RenderElement<
    PreformattedViewState,
    PreformattedElementRefs,
    PreformattedElement
>;
export type PreformattedElementPreRender = [PreformattedElementRefs, PreformattedElementRender];
export type PreformattedContract = JayContract<
    PreformattedViewState,
    PreformattedElementRefs,
    PreformattedSlowViewState,
    PreformattedFastViewState,
    PreformattedInteractiveViewState
>;

export function render(options?: RenderElementOptions): PreformattedElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: PreformattedViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', {}, [
                e('pre', { class: 'static' }, [
                    e('code', { class: 'language-ts' }, [
                        'export interface Item \u007B\n \x20\x20\x20name: string;\n\n \x20\x20\x20count: number;\n\u007D',
                    ]),
                ]),
                e('pre', { class: 'leading-newline' }, ['first line\n \x20\x20\x20indented']),
                e('pre', { class: 'sole-binding' }, [dt((vs) => vs.sample)]),
                e('pre', { class: 'mixed' }, [
                    dt((vs) => `name: ${vs.name}\n \x20\x20\x20count: \x20${vs.count}`),
                ]),
                e('pre', { class: 'elements' }, [
                    e('span', {}, ['a']),
                    ' ',
                    e('span', {}, ['b']),
                    '\n',
                    e('b', {}, [dt((vs) => vs.name)]),
                ]),
            ]),
        ) as PreformattedElement;
    return [refManager.getPublicAPI() as PreformattedElementRefs, render];
}
