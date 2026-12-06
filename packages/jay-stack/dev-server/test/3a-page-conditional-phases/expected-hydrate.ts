import {
    element as e,
    ReferencesManager,
    ConstructContext,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
    STATIC,
    // @ts-ignore
} from '/@fs{{ROOT}}/packages/runtime/runtime/dist/index.js';
export function hydrate(rootElement, options) {
    const [refManager, [refToggleButton]] = ReferencesManager.for(
        options,
        ['toggleButton'],
        [],
        [],
        [],
    );
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptElement('S0/0/0', {}, []),
                adoptElement('S0/0/1', {}, []),
                viewState.fastVisible ? adoptElement('S0/0/2', {}, []) : STATIC,
                viewState.fastHidden ? adoptElement('S0/0/3', {}, []) : STATIC,
                hydrateConditional(
                    (vs) => vs.interactiveVisible,
                    () => adoptElement('S0/0/4', {}, []),
                    () => e('span', { class: 'interactive-true' }, ['Interactive Visible']),
                    'S0/0/4',
                ),
                hydrateConditional(
                    (vs) => vs.interactiveHidden,
                    () => adoptElement('S0/0/5', {}, []),
                    () => e('span', { class: 'interactive-hidden' }, ['Interactive Hidden']),
                    'S0/0/5',
                ),
                hydrateConditional(
                    (vs) => vs.interactiveVisible,
                    () => adoptElement('S0/0/6', {}, []),
                    () => e('span', { class: 'mixed' }, ['Mixed']),
                    'S0/0/6',
                ),
                adoptElement('S0/0/7', {}, [], refToggleButton()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
