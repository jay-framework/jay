import {
    ReferencesManager,
    ConstructContext,
    adoptText,
    adoptElement,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
export function hydrate(rootElement, options) {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText((vs) => `Interactive Count: ${vs.interactiveCount}`, 'S0/0/2'),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
