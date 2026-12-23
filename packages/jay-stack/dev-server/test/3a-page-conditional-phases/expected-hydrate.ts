import {
    element as e,
    ReferencesManager,
    ConstructContext,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
    STATIC,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
export function hydrate(rootElement, options) {
    const [refManager, [refToggleButton]] = ReferencesManager.for(
        options,
        ['toggleButton'],
        [],
        [],
        [],
    );
    const create_S0_0_4 = () => e('span', { class: 'interactive-true' }, ['Interactive Visible']);
    const create_S0_0_5 = () => e('span', { class: 'interactive-hidden' }, ['Interactive Hidden']);
    const create_S0_0_6 = () => e('span', { class: 'mixed' }, ['Mixed']);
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
                    create_S0_0_4,
                    'S0/0/4',
                ),
                hydrateConditional(
                    (vs) => vs.interactiveHidden,
                    () => adoptElement('S0/0/5', {}, []),
                    create_S0_0_5,
                    'S0/0/5',
                ),
                hydrateConditional(
                    (vs) => vs.interactiveVisible,
                    () => adoptElement('S0/0/6', {}, []),
                    create_S0_0_6,
                    'S0/0/6',
                ),
                adoptElement('S0/0/7', {}, [], refToggleButton()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
