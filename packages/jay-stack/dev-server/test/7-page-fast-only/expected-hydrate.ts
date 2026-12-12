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
                adoptText((vs) => vs.label, 'S1/0/0'),
                adoptText((vs) => vs.value, 'S1/0/1'),
                adoptElement('S1/0/2', {}, [], refIncrement()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessWidget0 = makeHeadlessInstanceComponent(
    _headlessWidget0HydrateRender,
    widget,
    'S0/0/widget:AR0',
);
export function hydrate(rootElement, options) {
    const [refManager, [refWidgetAr0]] = ReferencesManager.for(options, [], [], ['widgetAr0'], []);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText((vs) => vs.title, 'S0/0/0'),
                childCompHydrate(
                    _HeadlessWidget0,
                    (vs) => ({ itemId: '1' }),
                    'S1/0',
                    refWidgetAr0(),
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
