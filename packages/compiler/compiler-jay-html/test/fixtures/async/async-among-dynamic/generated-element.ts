import {
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    conditional as c,
    dynamicElement as de,
    resolved,
    pending,
    rejected,
    ConstructContext,
    RenderElementOptions,
    JayContract,
} from '@jay-framework/runtime';

export interface AsyncAmongDynamicViewState {
    s1: string;
    flag: boolean;
    p1: Promise<string>;
}

export interface AsyncAmongDynamicElementRefs {}

export type AsyncAmongDynamicSlowViewState = {};
export type AsyncAmongDynamicFastViewState = AsyncAmongDynamicViewState;
export type AsyncAmongDynamicInteractiveViewState = AsyncAmongDynamicViewState;

export type AsyncAmongDynamicElement = JayElement<
    AsyncAmongDynamicViewState,
    AsyncAmongDynamicElementRefs
>;
export type AsyncAmongDynamicElementRender = RenderElement<
    AsyncAmongDynamicViewState,
    AsyncAmongDynamicElementRefs,
    AsyncAmongDynamicElement
>;
export type AsyncAmongDynamicElementPreRender = [
    AsyncAmongDynamicElementRefs,
    AsyncAmongDynamicElementRender,
];
export type AsyncAmongDynamicContract = JayContract<
    AsyncAmongDynamicViewState,
    AsyncAmongDynamicElementRefs,
    AsyncAmongDynamicSlowViewState,
    AsyncAmongDynamicFastViewState,
    AsyncAmongDynamicInteractiveViewState
>;

export function render(options?: RenderElementOptions): AsyncAmongDynamicElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: AsyncAmongDynamicViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', {}, [
                de('div', {}, [
                    c(
                        (vs) => vs.flag,
                        () => e('b', {}, ['F']),
                    ),
                    pending(
                        (vs) => vs.p1,
                        () => e('span', {}, ['Loading']),
                    ),
                    resolved<AsyncAmongDynamicViewState, string>(
                        (vs) => vs.p1,
                        () => e('span', {}, [dt((vs1) => vs1)]),
                    ),
                    rejected(
                        (vs) => vs.p1,
                        () => e('span', {}, [dt((vs1) => `err ${vs1.message}`)]),
                    ),
                    dt((vs) => ` tail ${vs.s1} `),
                ]),
            ]),
        ) as AsyncAmongDynamicElement;
    return [refManager.getPublicAPI() as AsyncAmongDynamicElementRefs, render];
}
