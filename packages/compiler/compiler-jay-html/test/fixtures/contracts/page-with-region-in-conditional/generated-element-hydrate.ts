import {
    BaseJayElement,
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    conditional as c,
    dynamicElement as de,
    ConstructContext,
    childComp,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    childCompHydrate,
    hydrateConditional,
    adoptDynamicElement,
} from '@jay-framework/runtime';
import { makePassthroughHeadlessInstanceComponent } from '@jay-framework/stack-client-runtime';
import {
    BadgeViewState,
    BadgeRefs,
    Status,
    BadgeInteractiveViewState,
} from '../page-with-structural-badge/badge/badge.jay-contract';

export interface PageWithRegionInConditionalViewState {
    shown: boolean;
    open: boolean;
    noteOpen: boolean;
    note: string;
}

export interface PageWithRegionInConditionalElementRefs {}

export type PageWithRegionInConditionalSlowViewState = {};
export type PageWithRegionInConditionalFastViewState = PageWithRegionInConditionalViewState;
export type PageWithRegionInConditionalInteractiveViewState = PageWithRegionInConditionalViewState;

export type PageWithRegionInConditionalElement = JayElement<
    PageWithRegionInConditionalViewState,
    PageWithRegionInConditionalElementRefs
>;
export type PageWithRegionInConditionalElementRender = RenderElement<
    PageWithRegionInConditionalViewState,
    PageWithRegionInConditionalElementRefs,
    PageWithRegionInConditionalElement
>;
export type PageWithRegionInConditionalElementPreRender = [
    PageWithRegionInConditionalElementRefs,
    PageWithRegionInConditionalElementRender,
];
export type PageWithRegionInConditionalContract = JayContract<
    PageWithRegionInConditionalViewState,
    PageWithRegionInConditionalElementRefs,
    PageWithRegionInConditionalSlowViewState,
    PageWithRegionInConditionalFastViewState,
    PageWithRegionInConditionalInteractiveViewState
>;

// Hydrate inline template for headless component: badge #0
type _HeadlessBadge0Element = JayElement<BadgeInteractiveViewState, BadgeRefs>;
type _HeadlessBadge0ElementRender = RenderElement<
    BadgeInteractiveViewState,
    BadgeRefs,
    _HeadlessBadge0Element
>;
type _HeadlessBadge0ElementPreRender = [BadgeRefs, _HeadlessBadge0ElementRender];

function _headlessBadge0HydrateRender(
    options?: RenderElementOptions,
): _HeadlessBadge0ElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S1_0_0_1 = (): BaseJayElement<BadgeViewState> =>
        e('i', {}, [dt((vs) => vs.label)]);
    const create_S1_0_0 = (): BaseJayElement<BadgeViewState> =>
        de('em', {}, [e('b', {}, ['OK']), c((vs) => vs.featured, create_S1_0_0_1)]);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptDynamicElement('S1/0', {}, [
                hydrateConditional(
                    (vs) => vs.status === Status.success,
                    () =>
                        adoptDynamicElement('S1/0/0', {}, [
                            adoptElement('S1/0/0/0', {}, []),
                            hydrateConditional(
                                (vs) => vs.featured,
                                () => adoptText((vs) => vs.label, 'S1/0/0/1'),
                                create_S1_0_0_1,
                                'S1/0/0/1',
                            ),
                        ]),
                    create_S1_0_0,
                    'S1/0/0',
                ),
            ]),
        ) as _HeadlessBadge0Element;
    return [refManager.getPublicAPI() as BadgeRefs, render];
}
const _HeadlessBadge0 = makePassthroughHeadlessInstanceComponent(
    _headlessBadge0HydrateRender,
    'S0/0/0/0/badge:AR0',
);

// Inline template for headless component: badge #1
type _HeadlessBadge1Element = JayElement<BadgeInteractiveViewState, BadgeRefs>;
type _HeadlessBadge1ElementRender = RenderElement<
    BadgeInteractiveViewState,
    BadgeRefs,
    _HeadlessBadge1Element
>;
type _HeadlessBadge1ElementPreRender = [BadgeRefs, _HeadlessBadge1ElementRender];

function _headlessBadge1Render(options?: RenderElementOptions): _HeadlessBadge1ElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            de('div', {}, [
                c(
                    (vs) => vs.status === Status.success,
                    () =>
                        de('em', {}, [
                            e('b', {}, ['OK']),
                            c(
                                (vs) => vs.featured,
                                () => e('i', {}, [dt((vs) => vs.label)]),
                            ),
                        ]),
                ),
            ]),
        ) as _HeadlessBadge1Element;
    return [refManager.getPublicAPI() as BadgeRefs, render];
}

const _HeadlessBadge1 = makePassthroughHeadlessInstanceComponent(
    _headlessBadge1Render,
    'S0/0/0/0/badge:AR0',
);

// Inline template for headless component: badge #2
type _HeadlessBadge2Element = JayElement<BadgeInteractiveViewState, BadgeRefs>;
type _HeadlessBadge2ElementRender = RenderElement<
    BadgeInteractiveViewState,
    BadgeRefs,
    _HeadlessBadge2Element
>;
type _HeadlessBadge2ElementPreRender = [BadgeRefs, _HeadlessBadge2ElementRender];

function _headlessBadge2Render(options?: RenderElementOptions): _HeadlessBadge2ElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            de('div', {}, [
                c(
                    (vs) => vs.status === Status.success,
                    () =>
                        de('em', {}, [
                            e('b', {}, ['OK']),
                            c(
                                (vs) => vs.featured,
                                () => e('i', {}, [dt((vs) => vs.label)]),
                            ),
                        ]),
                ),
            ]),
        ) as _HeadlessBadge2Element;
    return [refManager.getPublicAPI() as BadgeRefs, render];
}

const _HeadlessBadge2 = makePassthroughHeadlessInstanceComponent(
    _headlessBadge2Render,
    'S0/0/0/0/badge:AR0',
);

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): PageWithRegionInConditionalElementPreRender {
    const [refManager, [refBadgeAr0]] = ReferencesManager.for(options, [], [], ['badgeAr0'], []);
    const create_S0_0_0_0_0 = (): BaseJayElement<PageWithRegionInConditionalViewState> =>
        e('p', {}, [dt((vs) => vs.note)]);
    const create_S0_0_0_0 = (): BaseJayElement<PageWithRegionInConditionalViewState> =>
        de('section', {}, [
            c((vs) => vs.noteOpen, create_S0_0_0_0_0),
            childComp(
                _HeadlessBadge1,
                (vs: PageWithRegionInConditionalViewState) => ({
                    label: 'Live',
                    status: Status.success,
                    count: 42,
                    featured: true,
                }),
                refBadgeAr0(),
            ),
        ]);
    const create_S0_0_0 = (): BaseJayElement<PageWithRegionInConditionalViewState> =>
        de('main', {}, [
            c(
                (vs) => vs.open,
                () =>
                    de('section', {}, [
                        c((vs) => vs.noteOpen, create_S0_0_0_0_0),
                        childComp(
                            _HeadlessBadge2,
                            (vs: PageWithRegionInConditionalViewState) => ({
                                label: 'Live',
                                status: Status.success,
                                count: 42,
                                featured: true,
                            }),
                            refBadgeAr0(),
                        ),
                    ]),
            ),
        ]);
    const render = (viewState: PageWithRegionInConditionalViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                hydrateConditional(
                    (vs) => vs.shown,
                    () =>
                        adoptDynamicElement('S0/0/0', {}, [
                            hydrateConditional(
                                (vs) => vs.open,
                                () =>
                                    adoptDynamicElement('S0/0/0/0', {}, [
                                        hydrateConditional(
                                            (vs) => vs.noteOpen,
                                            () => adoptText((vs) => vs.note, 'S0/0/0/0/0'),
                                            create_S0_0_0_0_0,
                                            'S0/0/0/0/0',
                                        ),
                                        childCompHydrate(
                                            _HeadlessBadge0,
                                            (vs: PageWithRegionInConditionalViewState) => ({
                                                label: 'Live',
                                                status: Status.success,
                                                count: 42,
                                                featured: true,
                                            }),
                                            'S1/0',
                                            refBadgeAr0(),
                                        ),
                                    ]),
                                create_S0_0_0_0,
                                'S0/0/0/0',
                            ),
                        ]),
                    create_S0_0_0,
                    'S0/0/0',
                ),
            ]),
        ) as PageWithRegionInConditionalElement;
    return [refManager.getPublicAPI() as PageWithRegionInConditionalElementRefs, render];
}
