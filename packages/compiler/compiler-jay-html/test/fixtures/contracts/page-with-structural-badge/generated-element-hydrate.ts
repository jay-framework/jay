import {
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
import { BadgeRefs, Status, BadgeInteractiveViewState } from './badge/badge.jay-contract';

export interface PageWithStructuralBadgeViewState {
    pageTitle: string;
}

export interface PageWithStructuralBadgeElementRefs {
    ar0: BadgeRefs;
}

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
                        () => e('span', { class: 'badge-icon badge-icon--success' }, ['[OK]']),
                        'S1/0/0',
                    ),
                    hydrateConditional(
                        (vs) => vs.status === Status.warning,
                        () => adoptElement('S1/0/1', {}, []),
                        () => e('span', { class: 'badge-icon badge-icon--warning' }, ['[!]']),
                        'S1/0/1',
                    ),
                    hydrateConditional(
                        (vs) => vs.status === Status.error,
                        () => adoptElement('S1/0/2', {}, []),
                        () => e('span', { class: 'badge-icon badge-icon--error' }, ['[X]']),
                        'S1/0/2',
                    ),
                    adoptText((vs) => vs.label, 'S1/0/3'),
                    adoptText((vs) => `Count: ${vs.count}`, 'S1/0/4'),
                    hydrateConditional(
                        (vs) => vs.featured,
                        () => adoptElement('S1/0/5', {}, []),
                        () => e('span', { class: 'badge-star' }, ['FEATURED']),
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
    const [refManager, [refAr0]] = ReferencesManager.for(options, [], [], ['ar0'], []);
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
                    refAr0(),
                ),
            ]),
        ) as PageWithStructuralBadgeElement;
    return [refManager.getPublicAPI() as PageWithStructuralBadgeElementRefs, render];
}
