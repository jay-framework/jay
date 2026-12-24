import {
    element as e,
    dynamicText as dt,
    ReferencesManager,
    dynamicElement as de,
    forEach,
    ConstructContext,
    adoptText,
    adoptElement,
    hydrateForEach,
    adoptDynamicElement,
    STATIC,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
export function hydrate(rootElement, options) {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const create_S1_1 = (vs2) =>
        e('div', { class: 'item' }, [
            e('span', { class: 'label' }, [dt((vs22) => vs22.label)]),
            e('span', { class: 'count' }, [dt((vs22) => vs22.count)]),
        ]);
    const create_S0_0_1 = (vs1) =>
        de('div', { class: 'category' }, [
            e('h2', {}, [dt((vs12) => vs12.name)]),
            forEach((vs12) => vs12.items, create_S1_1, '_id'),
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
                            hydrateForEach(
                                (vs12) => vs12.items,
                                '_id',
                                'S1/1',
                                (vs2) => [adoptText((vs22) => vs22.count, 'S2/1')],
                                create_S1_1,
                            ),
                        ]),
                    ],
                    create_S0_0_1,
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
