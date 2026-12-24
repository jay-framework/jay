import {
    element as e,
    dynamicText as dt,
    ReferencesManager,
    ConstructContext,
    adoptText,
    hydrateForEach,
    adoptDynamicElement,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
export function hydrate(rootElement, options) {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S0_0_1 = (vs1) => e('ul', {}, [e('li', {}, [dt((vs12) => vs12.name)])]);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptText((vs) => vs.title, 'S0/0/0'),
                hydrateForEach(
                    (vs) => vs.items,
                    '_id',
                    'S0/0/1',
                    (vs1) => [adoptText((vs12) => vs12.name, 'S1/0')],
                    create_S0_0_1,
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
