import {
    element as e,
    dynamicText as dt,
    dynamicAttribute as da,
    ReferencesManager,
    ConstructContext,
    adoptText,
    adoptElement,
    childCompHydrate,
    hydrateConditional,
    adoptDynamicElement,
    // @ts-ignore
} from '/@fs{{ROOT}}/packages/runtime/runtime/dist/index.js';
// @ts-ignore
import { makeHeadlessInstanceComponent } from '/@fs{{ROOT}}/packages/jay-stack/stack-client-runtime/dist/index.js';
// @ts-ignore
import { header } from '/header/header';
// @ts-ignore
import { widget } from '/widget';
function _headlessWidget1HydrateRender(options) {
    const [refManager, [refIncrement]] = ReferencesManager.for(options, ['increment'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptDynamicElement('S2/0', {}, [
                adoptElement('S2/0/0', {}, []),
                hydrateConditional(
                    (vs) => !vs.showBadge,
                    () => adoptElement('S2/0/1', {}, [adoptText((vs) => vs.value, 'S2/0/1/0')]),
                    () =>
                        e('div', { class: 'basic' }, [
                            e('span', { class: 'value' }, [dt((vs) => vs.value)]),
                        ]),
                    'S2/0/1',
                ),
                hydrateConditional(
                    (vs) => vs.showBadge,
                    () =>
                        adoptElement('S2/0/2', {}, [
                            adoptText((vs) => vs.value, 'S2/0/2/0'),
                            adoptElement('S2/0/2/1', {}, [], refIncrement()),
                        ]),
                    () =>
                        e('div', { class: 'full' }, [
                            e('span', { class: 'value' }, [dt((vs) => vs.value)]),
                            e('button', {}, ['+1'], refIncrement()),
                        ]),
                    'S2/0/2',
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessWidget1 = makeHeadlessInstanceComponent(
    _headlessWidget1HydrateRender,
    widget,
    'S1/0/1/widget:AR0',
);
function _headlessHeader0HydrateRender(options) {
    const [refManager, [refAr0]] = ReferencesManager.for(options, [], [], ['ar0'], []);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S1/0', {}, [
                adoptElement('S1/0/0/0', { src: da((vs) => vs.logoUrl) }, []),
                childCompHydrate(_HeadlessWidget1, (vs) => ({ itemId: '1' }), 'S2/0', refAr0()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessHeader0 = makeHeadlessInstanceComponent(
    _headlessHeader0HydrateRender,
    header,
    'S0/0/header:AR0',
    ['ar0'],
);
export function hydrate(rootElement, options) {
    const [refManager, [refAr02]] = ReferencesManager.for(options, [], [], ['ar0'], []);
    const [refAr02FreeRefManager] = ReferencesManager.for(options, ['ar0'], [], [], []);
    refManager.get('ar0').setFreeRefManager(refAr02FreeRefManager);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                childCompHydrate(
                    _HeadlessHeader0,
                    (vs) => ({ logoUrl: '/logo.png' }),
                    'S1/0',
                    refAr02(),
                    refAr02FreeRefManager,
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
