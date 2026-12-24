import {
    element as e,
    dynamicText as dt,
    ReferencesManager,
    conditional as c,
    dynamicElement as de,
    ConstructContext,
    adoptText,
    adoptElement,
    hydrateConditional,
    hydrateForEach,
    adoptDynamicElement,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
export function hydrate(rootElement, options) {
    const [itemsRefManager, [refToggleButton]] = ReferencesManager.for(
        options,
        [],
        ['toggleButton'],
        [],
        [],
    );
    const [refManager, []] = ReferencesManager.for(options, [], [], [], [], {
        items: itemsRefManager,
    });
    const create_S1_1 = () => e('span', { class: 'badge' }, ['Active']);
    const create_S1_2 = () => e('span', { class: 'badge-off' }, ['Inactive']);
    const create_S0_0_1 = (vs1) =>
        de('div', { class: 'item' }, [
            e('span', { class: 'name' }, [dt((vs12) => vs12.name)]),
            c((vs12) => vs12.isActive, create_S1_1),
            c((vs12) => !vs12.isActive, create_S1_2),
            e('button', {}, ['Toggle'], refToggleButton()),
        ]);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptText((vs) => vs.title, 'S0/0/0'),
                hydrateForEach(
                    (vs) => vs.items,
                    '_id',
                    'S0/0/1',
                    (vs1) => [
                        adoptDynamicElement('S0/0/1', {}, [
                            adoptText((vs12) => vs12.name, 'S1/0'),
                            hydrateConditional(
                                (vs12) => vs12.isActive,
                                () => adoptElement('S1/1', {}, []),
                                create_S1_1,
                                'S1/1',
                            ),
                            hydrateConditional(
                                (vs12) => !vs12.isActive,
                                () => adoptElement('S1/2', {}, []),
                                create_S1_2,
                                'S1/2',
                            ),
                            adoptElement('S1/3', {}, [], refToggleButton()),
                        ]),
                    ],
                    create_S0_0_1,
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
