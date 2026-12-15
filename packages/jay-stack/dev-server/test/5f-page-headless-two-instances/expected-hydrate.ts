import {
    ReferencesManager,
    ConstructContext,
    adoptText,
    adoptElement,
    childCompHydrate,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
// @ts-ignore
import { makeHeadlessInstanceComponent } from '/node_modules/.vite/deps/@jay-framework_stack-client-runtime.js';
// @ts-ignore
import { widget } from '/widget';
function _headlessWidget0HydrateRender(options) {
    const [refManager, [refIncrement]] = ReferencesManager.for(options, ['increment'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S1/0', {}, [
                adoptText((vs) => vs.value, 'S1/0/1'),
                adoptElement('S1/0/2', {}, [], refIncrement()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessWidget0 = makeHeadlessInstanceComponent(
    _headlessWidget0HydrateRender,
    widget,
    'S0/0/1/widget:AR0',
);
function _headlessWidget1HydrateRender(options) {
    const [refManager, [refIncrement2]] = ReferencesManager.for(options, ['increment'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S2/0', {}, [
                adoptText((vs) => vs.value, 'S2/0/1'),
                adoptElement('S2/0/2', {}, [], refIncrement2()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessWidget1 = makeHeadlessInstanceComponent(
    _headlessWidget1HydrateRender,
    widget,
    'S0/0/2/widget:AR1',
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
                    (vs) => ({ itemId: '1' }),
                    'S1/0',
                    refWidgetAr0(),
                ),
                childCompHydrate(
                    _HeadlessWidget1,
                    (vs) => ({ itemId: '3' }),
                    'S2/0',
                    refWidgetAr1(),
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
