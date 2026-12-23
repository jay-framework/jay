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
    const [itemsRefManager, [refChoiceButton]] = ReferencesManager.for(
        options,
        [],
        ['choiceButton'],
        [],
        [],
    );
    const [refManager, []] = ReferencesManager.for(options, [], [], [], [], {
        items: itemsRefManager,
    });
    const create_S1_0 = () =>
        e('button', { class: 'choice out-of-stock' }, [dt((vs1) => vs1.name)], refChoiceButton());
    const create_S1_1 = () =>
        e('button', { class: 'choice' }, [dt((vs1) => vs1.name)], refChoiceButton());
    const create_S0_0_1 = (vs1) =>
        de('div', { class: 'item' }, [
            c((vs12) => !vs12.inStock, create_S1_0),
            c((vs12) => vs12.inStock, create_S1_1),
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
                            hydrateConditional(
                                (vs12) => !vs12.inStock,
                                () =>
                                    adoptElement(
                                        'S1/0',
                                        {},
                                        [adoptText((vs12) => vs12.name, 'S1/0')],
                                        refChoiceButton(),
                                    ),
                                create_S1_0,
                                'S1/0',
                            ),
                            hydrateConditional(
                                (vs12) => vs12.inStock,
                                () =>
                                    adoptElement(
                                        'S1/1',
                                        {},
                                        [adoptText((vs12) => vs12.name, 'S1/1')],
                                        refChoiceButton(),
                                    ),
                                create_S1_1,
                                'S1/1',
                            ),
                        ]),
                    ],
                    create_S0_0_1,
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
