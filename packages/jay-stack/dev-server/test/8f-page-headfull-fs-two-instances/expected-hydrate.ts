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
import { header } from '/header/header';
function _headlessHeader0HydrateRender(options) {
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
const _HeadlessHeader0 = makeHeadlessInstanceComponent(
    _headlessHeader0HydrateRender,
    header,
    'S0/0/1/header:AR0',
);
function _headlessHeader1HydrateRender(options) {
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
const _HeadlessHeader1 = makeHeadlessInstanceComponent(
    _headlessHeader1HydrateRender,
    header,
    'S0/0/2/header:AR1',
);
export function hydrate(rootElement, options) {
    const [refManager, [refHeaderAr0, refHeaderAr1]] = ReferencesManager.for(
        options,
        [],
        [],
        ['headerAr0', 'headerAr1'],
        [],
    );
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                childCompHydrate(
                    _HeadlessHeader0,
                    (vs) => ({ itemId: '1' }),
                    'S1/0',
                    refHeaderAr0(),
                ),
                childCompHydrate(
                    _HeadlessHeader1,
                    (vs) => ({ itemId: '3' }),
                    'S2/0',
                    refHeaderAr1(),
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
