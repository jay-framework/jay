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
                adoptText((vs) => vs.title, 'S0/0/0'),
                adoptText((vs) => `Count: ${vs.count}`, 'S0/0/1'),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
