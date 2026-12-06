import {
    element as e,
    ReferencesManager,
    ConstructContext,
    adoptText,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
    // @ts-ignore
} from '/@fs{{ROOT}}/packages/runtime/runtime/dist/index.js';
export function hydrate(rootElement, options) {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptText((vs) => vs.message, 'S0/0/0'),
                hydrateConditional(
                    (vs) => vs.isActive,
                    () => adoptElement('S0/0/1', {}, []),
                    () => e('span', {}, ['Active']),
                    'S0/0/1',
                ),
                hydrateConditional(
                    (vs) => !vs.isActive,
                    () => adoptElement('S0/0/2', {}, []),
                    () => e('span', {}, ['Inactive']),
                    'S0/0/2',
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
