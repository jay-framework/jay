import {
    element as e,
    dynamicText as dt,
    ReferencesManager,
    conditional as c,
    dynamicElement as de,
    forEach,
    ConstructContext,
    adoptText,
    adoptElement,
    hydrateConditional,
    hydrateForEach,
    adoptDynamicElement,
    STATIC,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
export function hydrate(rootElement, options) {
    const [itemsRefManager, []] = ReferencesManager.for(options, [], [], [], []);
    const [categoriesRefManager, [refToggleButton]] = ReferencesManager.for(
        options,
        [],
        ['toggleButton'],
        [],
        [],
        {
            items: itemsRefManager,
        },
    );
    const [refManager, []] = ReferencesManager.for(options, [], [], [], [], {
        categories: categoriesRefManager,
    });
    const create_S1_2 = () => e('span', { class: 'active-badge' }, ['Active']);
    const create_S1_3 = (vs2) => e('ul', {}, [e('li', {}, [dt((vs22) => vs22.label)])]);
    const create_S0_0_1 = (vs1) =>
        de('div', { class: 'category' }, [
            e('h2', {}, [dt((vs12) => vs12.name)]),
            c(
                (vs12) => vs12.showDetails,
                () => e('p', { class: 'details' }, ['Details visible']),
            ),
            c((vs12) => vs12.isActive, create_S1_2),
            forEach((vs12) => vs12.items, create_S1_3, '_id'),
            e('button', {}, ['Toggle'], refToggleButton()),
        ]);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptElement('S0/0/0', {}, []),
                hydrateForEach(
                    (vs) => vs.categories,
                    '_id',
                    'S0/0/1',
                    (vs1) => [
                        adoptDynamicElement('S0/0/1', {}, [
                            STATIC,
                            vs1.showDetails ? adoptElement('S1/1', {}, []) : STATIC,
                            hydrateConditional(
                                (vs12) => vs12.isActive,
                                () => adoptElement('S1/2', {}, []),
                                create_S1_2,
                                'S1/2',
                            ),
                            hydrateForEach(
                                (vs12) => vs12.items,
                                '_id',
                                'S1/3',
                                (vs2) => [adoptText((vs22) => vs22.label, 'S2/0')],
                                create_S1_3,
                            ),
                            adoptElement('S1/4', {}, [], refToggleButton()),
                        ]),
                    ],
                    create_S0_0_1,
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
