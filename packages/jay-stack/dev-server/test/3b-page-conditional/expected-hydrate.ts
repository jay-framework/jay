import {
    element as e,
    ReferencesManager,
    ConstructContext,
    adoptText,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
export function hydrate(rootElement, options) {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S0_0_1 = () => e('span', {}, ['Active']);
    const create_S0_0_2 = () => e('span', {}, ['Inactive']);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptText((vs) => vs.message, 'S0/0/0'),
                hydrateConditional(
                    (vs) => vs.isActive,
                    () => adoptElement('S0/0/1', {}, []),
                    create_S0_0_1,
                    'S0/0/1',
                ),
                hydrateConditional(
                    (vs) => !vs.isActive,
                    () => adoptElement('S0/0/2', {}, []),
                    create_S0_0_2,
                    'S0/0/2',
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
