import {
    element as e,
    dynamicAttribute as da,
    ReferencesManager,
    ConstructContext,
    adoptElement,
    childCompHydrate,
    hydrateConditional,
    adoptDynamicElement,
    STATIC,
    classNames as cx,
    // @ts-ignore
} from '/@fs./node_modules/.vite/deps/@jay-framework_runtime.js';
// @ts-ignore
import { makePassthroughHeadlessInstanceComponent } from '/@fs./node_modules/.vite/deps/@jay-framework_stack-client-runtime.js';
// @ts-ignore
import { Status } from './components/badge/badge.jay-contract';
export var CurrentStatus = /* @__PURE__ */ ((CurrentStatus2) => {
    CurrentStatus2[(CurrentStatus2['success'] = 0)] = 'success';
    CurrentStatus2[(CurrentStatus2['warning'] = 1)] = 'warning';
    CurrentStatus2[(CurrentStatus2['error'] = 2)] = 'error';
    return CurrentStatus2;
})(CurrentStatus || {});
function _headlessBadge0HydrateRender(options) {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S1_0_0 = () => e('span', { class: 'badge-icon badge-icon--success' }, ['[OK]']);
    const create_S1_0_1 = () => e('span', { class: 'badge-icon badge-icon--warning' }, ['[!]']);
    const create_S1_0_2 = () => e('span', { class: 'badge-icon badge-icon--error' }, ['[X]']);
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
                    adoptElement('S1/0/3', {}, []),
                    adoptElement('S1/0/4', {}, []),
                    viewState.featured ? adoptElement('S1/0/5', {}, []) : STATIC,
                ],
            ),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessBadge0 = makePassthroughHeadlessInstanceComponent(
    _headlessBadge0HydrateRender,
    'S0/0/badge:AR0',
);
function _headlessBadge1HydrateRender(options) {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S2_0_0 = () => e('span', { class: 'badge-icon badge-icon--success' }, ['[OK]']);
    const create_S2_0_1 = () => e('span', { class: 'badge-icon badge-icon--warning' }, ['[!]']);
    const create_S2_0_2 = () => e('span', { class: 'badge-icon badge-icon--error' }, ['[X]']);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptDynamicElement(
                'S2/0',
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
                        () => adoptElement('S2/0/0', {}, []),
                        create_S2_0_0,
                        'S2/0/0',
                    ),
                    hydrateConditional(
                        (vs) => vs.status === Status.warning,
                        () => adoptElement('S2/0/1', {}, []),
                        create_S2_0_1,
                        'S2/0/1',
                    ),
                    hydrateConditional(
                        (vs) => vs.status === Status.error,
                        () => adoptElement('S2/0/2', {}, []),
                        create_S2_0_2,
                        'S2/0/2',
                    ),
                    adoptElement('S2/0/3', {}, []),
                    adoptElement('S2/0/4', {}, []),
                    viewState.featured ? adoptElement('S2/0/5', {}, []) : STATIC,
                ],
            ),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessBadge1 = makePassthroughHeadlessInstanceComponent(
    _headlessBadge1HydrateRender,
    'S0/0/badge:AR1',
);
export function hydrate(rootElement, options) {
    const [refManager, [refCycleButton, refBadgeAr0, refBadgeAr1]] = ReferencesManager.for(
        options,
        ['cycleButton'],
        [],
        ['badgeAr0', 'badgeAr1'],
        [],
    );
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                childCompHydrate(
                    _HeadlessBadge0,
                    (vs) => ({
                        label: 'Live Status',
                        status: Status.success,
                        count: 42,
                        featured: true,
                    }),
                    'S1/0',
                    refBadgeAr0(),
                ),
                childCompHydrate(
                    _HeadlessBadge1,
                    (vs) => ({
                        label: 'Dynamic Status',
                        status: vs.currentStatus,
                        count: vs.liveCount,
                        featured: false,
                    }),
                    'S2/0',
                    refBadgeAr1(),
                ),
                adoptElement('S0/0/1', {}, [], refCycleButton()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
