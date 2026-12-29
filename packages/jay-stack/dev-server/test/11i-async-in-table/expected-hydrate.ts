import {
    ReferencesManager,
    ConstructContext,
    adoptText,
    adoptElement,
    adoptDynamicElement,
    STATIC,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
export function hydrate(rootElement, options) {
    const [refManager, [refBump]] = ReferencesManager.for(options, ['bump'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptDynamicElement('S0/0/3', {}, [
                    STATIC,
                    adoptText((vs) => ` count ${vs.count} `, 'S0/0/3/t0'),
                    adoptElement('S0/0/3/2', {}, [], refBump()),
                ]),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
