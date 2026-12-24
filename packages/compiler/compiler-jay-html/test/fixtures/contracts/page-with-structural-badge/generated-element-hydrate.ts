import {
    BaseJayElement,
    JayElement,
    element as e,
    dynamicAttribute as da,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    childComp,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    childCompHydrate,
    hydrateConditional,
    adoptDynamicElement,
    classNames as cx,
} from '@jay-framework/runtime';
import { makePassthroughHeadlessInstanceComponent } from '@jay-framework/stack-client-runtime';
import {
    BadgeViewState,
    BadgeRefs,
    Status,
    BadgeInteractiveViewState,
} from './badge/badge.jay-contract';

export interface PageWithStructuralBadgeViewState {
    pageTitle: string;
}

export interface PageWithStructuralBadgeElementRefs {}

export type PageWithStructuralBadgeSlowViewState = {};
export type PageWithStructuralBadgeFastViewState = PageWithStructuralBadgeViewState;
export type PageWithStructuralBadgeInteractiveViewState = PageWithStructuralBadgeViewState;

export type PageWithStructuralBadgeElement = JayElement<
    PageWithStructuralBadgeViewState,
    PageWithStructuralBadgeElementRefs
>;
export type PageWithStructuralBadgeElementRender = RenderElement<
    PageWithStructuralBadgeViewState,
    PageWithStructuralBadgeElementRefs,
    PageWithStructuralBadgeElement
>;
export type PageWithStructuralBadgeElementPreRender = [
    PageWithStructuralBadgeElementRefs,
    PageWithStructuralBadgeElementRender,
];
export type PageWithStructuralBadgeContract = JayContract<
    PageWithStructuralBadgeViewState,
    PageWithStructuralBadgeElementRefs,
    PageWithStructuralBadgeSlowViewState,
    PageWithStructuralBadgeFastViewState,
    PageWithStructuralBadgeInteractiveViewState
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
    const create_S1_0_0 = (): BaseJayElement<BadgeViewState> =>
        e('span', { class: 'badge-icon badge-icon--success' }, ['[OK]']);
    const create_S1_0_1 = (): BaseJayElement<BadgeViewState> =>
        e('span', { class: 'badge-icon badge-icon--warning' }, ['[!]']);
    const create_S1_0_2 = (): BaseJayElement<BadgeViewState> =>
        e('span', { class: 'badge-icon badge-icon--error' }, ['[X]']);
    const create_S1_0_5 = (): BaseJayElement<BadgeViewState> =>
        e('span', { class: 'badge-star' }, ['FEATURED']);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptDynamicElement(
                'S1/0',
                {
                    class: da((vs) =>
                        cx(
                            'badge',
                            vs.status === Status.success ? 'badge--success' : '',
                            vs.status === Status.warning ? 'badge--warning' : '',
                            vs.status === Status.error ? 'badge--error' : '',
                        ),
                    ),
                },
                [
                    hydrateConditional(
                        (vs) => vs.status === Status.success,
                        () => adoptElement('S1/0/0', {}, []),
                        create_S1_0_0,
                        'S1/0/0',
                    ),
                    hydrateConditional(
                        (vs) => vs.status === Status.warning,
                        () => adoptElement('S1/0/1', {}, []),
                        create_S1_0_1,
                        'S1/0/1',
                    ),
                    hydrateConditional(
                        (vs) => vs.status === Status.error,
                        () => adoptElement('S1/0/2', {}, []),
                        create_S1_0_2,
                        'S1/0/2',
                    ),
                    adoptText((vs) => vs.label, 'S1/0/3'),
                    adoptText((vs) => `Count: ${vs.count}`, 'S1/0/4'),
                    hydrateConditional(
                        (vs) => vs.featured,
                        () => adoptElement('S1/0/5', {}, []),
                        create_S1_0_5,
                        'S1/0/5',
                    ),
                ],
            ),
        ) as _HeadlessBadge0Element;
    return [refManager.getPublicAPI() as BadgeRefs, render];
}
const _HeadlessBadge0 = makePassthroughHeadlessInstanceComponent(
    _headlessBadge0HydrateRender,
    'S0/0/badge:AR0',
);

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): PageWithStructuralBadgeElementPreRender {
    const [refManager, [refBadgeAr0]] = ReferencesManager.for(options, [], [], ['badgeAr0'], []);
    const render = (viewState: PageWithStructuralBadgeViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText((vs) => vs.pageTitle, 'S0/0/0'),
                childCompHydrate(
                    _HeadlessBadge0,
                    (vs: PageWithStructuralBadgeViewState) => ({
                        label: 'Live Status',
                        status: Status.success,
                        count: 42,
                        featured: true,
                    }),
                    'S1/0',
                    refBadgeAr0(),
                ),
            ]),
        ) as PageWithStructuralBadgeElement;
    return [refManager.getPublicAPI() as PageWithStructuralBadgeElementRefs, render];
}
