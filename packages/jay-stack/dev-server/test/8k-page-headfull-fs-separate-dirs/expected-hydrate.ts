import {
    dynamicAttribute as da,
    ReferencesManager,
    ConstructContext,
    adoptText,
    adoptElement,
    childCompHydrate,
    // @ts-ignore
} from '/@fs./node_modules/.vite/deps/@jay-framework_runtime.js';
// @ts-ignore
import { makeHeadlessInstanceComponent } from '/@fs./node_modules/.vite/deps/@jay-framework_stack-client-runtime.js';
// @ts-ignore
import { TestHeader } from '/@fs./components/header/header';
function _headlessHeader0HydrateRender(options) {
    const [refManager, [refIncrement]] = ReferencesManager.for(options, ['increment'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S1/0', {}, [
                adoptElement('S1/0/0', { src: da((vs) => vs.logoUrl) }, []),
                adoptText((vs) => vs.cartCount, 'S1/0/1'),
                adoptElement('S1/0/2', {}, [], refIncrement()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessHeader0 = makeHeadlessInstanceComponent(
    _headlessHeader0HydrateRender,
    TestHeader,
    'S0/0/header:AR0',
);
export function hydrate(rootElement, options) {
    const [refManager, [refHeaderAr0]] = ReferencesManager.for(options, [], [], ['headerAr0'], []);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                childCompHydrate(
                    _HeadlessHeader0,
                    (vs) => ({ logoUrl: '/logo.png' }),
                    'S1/0',
                    refHeaderAr0(),
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
