import {
    BaseJayElement,
    JayElement,
    element as e,
    svgElement as svg,
    dynamicText as dt,
    dynamicAttribute as da,
    RenderElement,
    ReferencesManager,
    svgDynamicElement as dsvg,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    hydrateConditional,
    hydrateForEach,
    adoptDynamicElement,
} from '@jay-framework/runtime';

export interface PointOfConditionalSvgChildViewState {
    id: string;
    x: string;
}

export interface ConditionalSvgChildViewState {
    marked: boolean;
    label: string;
    points: Array<PointOfConditionalSvgChildViewState>;
}

export interface ConditionalSvgChildElementRefs {}

export type ConditionalSvgChildSlowViewState = {};
export type ConditionalSvgChildFastViewState = ConditionalSvgChildViewState;
export type ConditionalSvgChildInteractiveViewState = ConditionalSvgChildViewState;

export type ConditionalSvgChildElement = JayElement<
    ConditionalSvgChildViewState,
    ConditionalSvgChildElementRefs
>;
export type ConditionalSvgChildElementRender = RenderElement<
    ConditionalSvgChildViewState,
    ConditionalSvgChildElementRefs,
    ConditionalSvgChildElement
>;
export type ConditionalSvgChildElementPreRender = [
    ConditionalSvgChildElementRefs,
    ConditionalSvgChildElementRender,
];
export type ConditionalSvgChildContract = JayContract<
    ConditionalSvgChildViewState,
    ConditionalSvgChildElementRefs,
    ConditionalSvgChildSlowViewState,
    ConditionalSvgChildFastViewState,
    ConditionalSvgChildInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): ConditionalSvgChildElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S0_0_0_0 = (): BaseJayElement<ConditionalSvgChildViewState> =>
        svg('g', {}, [svg('path', { d: 'M0 0' }, []), svg('text', {}, [dt((vs) => vs.label)])]);
    const create_S0_0_0_1 = (
        vs1: PointOfConditionalSvgChildViewState,
    ): BaseJayElement<PointOfConditionalSvgChildViewState> =>
        svg('circle', { cx: da((vs1) => vs1.x), cy: '1', r: '1' }, []);
    const render = (viewState: ConditionalSvgChildViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptDynamicElement('S0/0/0', {}, [
                    hydrateConditional(
                        (vs) => vs.marked,
                        () =>
                            adoptElement('S0/0/0/0', {}, [
                                adoptText((vs) => vs.label, 'S0/0/0/0/1'),
                            ]),
                        create_S0_0_0_0,
                        'S0/0/0/0',
                    ),
                    hydrateForEach(
                        (vs: ConditionalSvgChildViewState) => vs.points,
                        'id',
                        'S0/0/0/1',
                        (vs1: PointOfConditionalSvgChildViewState) => [
                            adoptElement('S0/0/0/1', { cx: da((vs1) => vs1.x) }, []),
                        ],
                        create_S0_0_0_1,
                    ),
                ]),
            ]),
        ) as ConditionalSvgChildElement;
    return [refManager.getPublicAPI() as ConditionalSvgChildElementRefs, render];
}
