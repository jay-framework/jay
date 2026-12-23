import {
    element as e,
    ReferencesManager,
    ConstructContext,
    adoptText,
    adoptElement,
    childCompHydrate,
    hydrateConditional,
    adoptDynamicElement,
    STATIC,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
// @ts-ignore
import { makeHeadlessInstanceComponent } from '/node_modules/.vite/deps/@jay-framework_stack-client-runtime.js';
// @ts-ignore
import { Status } from '/widget.jay-contract';
// @ts-ignore
import { widget } from '/widget';
export var ReqStatus = /* @__PURE__ */ ((ReqStatus2) => {
    ReqStatus2[(ReqStatus2['success'] = 0)] = 'success';
    ReqStatus2[(ReqStatus2['warning'] = 1)] = 'warning';
    ReqStatus2[(ReqStatus2['error'] = 2)] = 'error';
    return ReqStatus2;
})(ReqStatus || {});
function _headlessWidget0HydrateRender(options) {
    const [refManager, [refBump]] = ReferencesManager.for(options, ['bump'], [], [], []);
    const create_S1_0_0 = () => e('span', { class: 'icon-ok' }, ['[OK]']);
    const create_S1_0_1 = () => e('span', { class: 'icon-warn' }, ['[!]']);
    const create_S1_0_2 = () => e('span', { class: 'icon-err' }, ['[X]']);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptDynamicElement('S1/0', {}, [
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
                adoptText((vs) => `Count: ${vs.count}`, 'S1/0/4'),
                viewState.active ? adoptElement('S1/0/5', {}, []) : STATIC,
                adoptElement('S1/0/6', {}, [], refBump()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessWidget0 = makeHeadlessInstanceComponent(
    _headlessWidget0HydrateRender,
    widget,
    'S0/0/widget:AR0',
);
function _headlessWidget1HydrateRender(options) {
    const [refManager, [refBump2]] = ReferencesManager.for(options, ['bump'], [], [], []);
    const create_S2_0_0 = () => e('span', { class: 'icon-ok' }, ['[OK]']);
    const create_S2_0_1 = () => e('span', { class: 'icon-warn' }, ['[!]']);
    const create_S2_0_2 = () => e('span', { class: 'icon-err' }, ['[X]']);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptDynamicElement('S2/0', {}, [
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
                adoptText((vs) => `Count: ${vs.count}`, 'S2/0/4'),
                viewState.active ? adoptElement('S2/0/5', {}, []) : STATIC,
                adoptElement('S2/0/6', {}, [], refBump2()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessWidget1 = makeHeadlessInstanceComponent(
    _headlessWidget1HydrateRender,
    widget,
    'S0/0/widget:AR1',
);
export function hydrate(rootElement, options) {
    const [refManager, [refWidgetAr0, refWidgetAr1]] = ReferencesManager.for(
        options,
        [],
        [],
        ['widgetAr0', 'widgetAr1'],
        [],
    );
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                childCompHydrate(
                    _HeadlessWidget0,
                    (vs) => ({ itemId: 'A', status: Status.warning, count: 5, active: false }),
                    'S1/0',
                    refWidgetAr0(),
                ),
                childCompHydrate(
                    _HeadlessWidget1,
                    (vs) => ({
                        itemId: 'B',
                        status: vs.reqStatus,
                        count: vs.reqCount,
                        active: vs.reqActive,
                    }),
                    'S2/0',
                    refWidgetAr1(),
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
