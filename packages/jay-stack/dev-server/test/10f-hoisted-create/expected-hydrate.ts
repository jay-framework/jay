import {
    element as e,
    svgElement as svg,
    dynamicText as dt,
    ReferencesManager,
    conditional as c,
    dynamicElement as de,
    svgDynamicElement as dsvg,
    forEach,
    ConstructContext,
    adoptText,
    adoptElement,
    hydrateConditional,
    hydrateForEach,
    adoptDynamicElement,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
export function hydrate(rootElement, options) {
    const [itemsRefManager, [refSelect]] = ReferencesManager.for(options, [], ['select'], [], []);
    const [refManager, [refTogglePanel, refToggleList]] = ReferencesManager.for(
        options,
        ['togglePanel', 'toggleList'],
        [],
        [],
        [],
        {
            items: itemsRefManager,
        },
    );
    const create_S1_1 = () => e('b', {}, [dt((vs1, _p1) => `${vs1.name} in ${_p1.title}`)]);
    const create_S0_0_1_1_0 = (vs1) =>
        de('li', {}, [
            e('button', {}, [dt((vs12) => vs12.name)], refSelect()),
            c((vs12) => vs12.selected, create_S1_1),
        ]);
    const create_S0_0_1_1 = () =>
        de('ul', {}, [forEach((vs) => vs.items, create_S0_0_1_1_0, '_id', true)]);
    const create_S0_0_1_2_0 = () => svg('g', {}, [svg('path', { d: 'M0 0L9 9' }, [])]);
    const create_S0_0_1 = () =>
        de('div', { class: 'panel' }, [
            e('button', { class: 'toggle-list' }, ['List'], refToggleList()),
            c((vs) => vs.listOpen, create_S0_0_1_1),
            dsvg('svg', { viewBox: '0 0 10 10' }, [c((vs) => vs.listOpen, create_S0_0_1_2_0)]),
        ]);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptElement('S0/0/0', {}, [], refTogglePanel()),
                hydrateConditional(
                    (vs) => vs.panelOpen,
                    () =>
                        adoptDynamicElement('S0/0/1', {}, [
                            adoptElement('S0/0/1/0', {}, [], refToggleList()),
                            hydrateConditional(
                                (vs) => vs.listOpen,
                                () =>
                                    adoptDynamicElement('S0/0/1/1', {}, [
                                        hydrateForEach(
                                            (vs) => vs.items,
                                            '_id',
                                            'S0/0/1/1/0',
                                            (vs1) => [
                                                adoptDynamicElement('S0/0/1/1/0', {}, [
                                                    adoptElement(
                                                        'S1/0',
                                                        {},
                                                        [adoptText((vs12) => vs12.name, 'S1/0')],
                                                        refSelect(),
                                                    ),
                                                    hydrateConditional(
                                                        (vs12) => vs12.selected,
                                                        () =>
                                                            adoptText(
                                                                (vs12, _p1) =>
                                                                    `${vs12.name} in ${_p1.title}`,
                                                                'S1/1',
                                                            ),
                                                        create_S1_1,
                                                        'S1/1',
                                                    ),
                                                ]),
                                            ],
                                            create_S0_0_1_1_0,
                                            true,
                                        ),
                                    ]),
                                create_S0_0_1_1,
                                'S0/0/1/1',
                            ),
                            adoptDynamicElement('S0/0/1/2', {}, [
                                hydrateConditional(
                                    (vs) => vs.listOpen,
                                    () => adoptElement('S0/0/1/2/0', {}, []),
                                    create_S0_0_1_2_0,
                                    'S0/0/1/2/0',
                                ),
                            ]),
                        ]),
                    create_S0_0_1,
                    'S0/0/1',
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
