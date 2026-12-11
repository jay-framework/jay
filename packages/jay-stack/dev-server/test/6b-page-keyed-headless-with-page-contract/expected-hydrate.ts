import {
    element as e,
    dynamicAttribute as da,
    ReferencesManager,
    ConstructContext,
    adoptText,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
export function hydrate(rootElement, options) {
    const [headlessRefManager, [refToggle]] = ReferencesManager.for(
        options,
        ['toggle'],
        [],
        [],
        [],
    );
    const [refManager, [refPageButton]] = ReferencesManager.for(
        options,
        ['pageButton'],
        [],
        [],
        [],
        {
            headless: headlessRefManager,
        },
    );
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptText((vs) => vs.headless?.message, 'S0/0/0'),
                hydrateConditional(
                    (vs) => vs.headless?.isActive,
                    () => adoptElement('S0/0/1', {}, []),
                    () => e('span', { class: 'active' }, ['on']),
                    'S0/0/1',
                ),
                adoptElement('S0/0/2', { 'aria-invalid': da((vs) => vs.headless?.invalid) }, []),
                adoptElement('S0/0/3', {}, [], refToggle()),
                adoptElement('S0/0/4', {}, [], refPageButton()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
