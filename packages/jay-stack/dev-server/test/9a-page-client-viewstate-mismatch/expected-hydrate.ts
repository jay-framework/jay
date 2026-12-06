import {
    element as e,
    dynamicText as dt,
    ReferencesManager,
    ConstructContext,
    adoptText,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
    // @ts-ignore
} from '/@fs{{ROOT}}/packages/runtime/runtime/dist/index.js';
export function hydrate(rootElement, options) {
    const [statusRefManager, [refIncrement]] = ReferencesManager.for(
        options,
        ['increment'],
        [],
        [],
        [],
    );
    const [refManager, []] = ReferencesManager.for(options, [], [], [], [], {
        status: statusRefManager,
    });
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptElement('S0/0/0', {}, []),
                hydrateConditional(
                    (vs) => vs.status?.showBanner,
                    () =>
                        adoptElement('S0/0/1', {}, [
                            adoptText((vs) => vs.status?.bannerText, 'S0/0/1/0'),
                        ]),
                    () =>
                        e('div', { class: 'banner' }, [
                            e('span', { class: 'banner-text' }, [
                                dt((vs) => vs.status?.bannerText),
                            ]),
                        ]),
                    'S0/0/1',
                ),
                adoptText((vs) => `Count: ${vs.status?.counter}`, 'S0/0/2'),
                adoptElement('S0/0/3', {}, [], refIncrement()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
