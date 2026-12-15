import {
    element as e,
    dynamicText as dt,
    ReferencesManager,
    ConstructContext,
    childComp,
    adoptText,
    adoptElement,
    childCompHydrate,
    hydrateForEach,
    adoptDynamicElement,
    // @ts-ignore
} from '/node_modules/.vite/deps/@jay-framework_runtime.js';
// @ts-ignore
import { makeHeadlessInstanceComponent } from '/node_modules/.vite/deps/@jay-framework_stack-client-runtime.js';
// @ts-ignore
import { widget } from '/widget';
function _headlessWidget0HydrateRender(options) {
    const [refManager, [refIncrement]] = ReferencesManager.for(options, ['increment'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S2/0', {}, [
                adoptText((vs) => vs.label, 'S2/0/0'),
                adoptText((vs) => vs.value, 'S2/0/1'),
                adoptElement('S2/0/2', {}, [], refIncrement()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessWidget0Adopt = makeHeadlessInstanceComponent(
    _headlessWidget0HydrateRender,
    widget,
    (dataIds) => [...dataIds, 'widget:AR0'].toString(),
);
function _headlessWidget1Render(options) {
    const [refManager, [refIncrement]] = ReferencesManager.for(options, ['increment'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', { class: 'widget' }, [
                e('span', { class: 'label' }, [dt((vs) => vs.label)]),
                e('span', { class: 'value' }, [dt((vs) => vs.value)]),
                e('button', {}, ['+1'], refIncrement()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessWidget1 = makeHeadlessInstanceComponent(_headlessWidget1Render, widget, (dataIds) =>
    [...dataIds, 'widget:AR0'].toString(),
);
export function hydrate(rootElement, options) {
    const [itemsRefManager, [refWidgetAr0]] = ReferencesManager.for(
        options,
        [],
        [],
        [],
        ['widgetAr0'],
    );
    const [refManager, [refAddButton, refRemoveButton]] = ReferencesManager.for(
        options,
        ['addButton', 'removeButton'],
        [],
        [],
        [],
        {
            items: itemsRefManager,
        },
    );
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptElement('S0/0/0', {}, []),
                hydrateForEach(
                    (vs) => vs.items,
                    '_id',
                    'S0/0/1',
                    (vs1) => [
                        adoptText((vs12) => vs12.name, 'S1/0/0'),
                        childCompHydrate(
                            _HeadlessWidget0Adopt,
                            (vs12) => ({ itemId: vs12._id }),
                            'S2/0',
                            refWidgetAr0(),
                        ),
                    ],
                    (vs1) => {
                        return e('div', { class: 'list' }, [
                            e('div', { class: 'card' }, [
                                e('strong', {}, [dt((vs12) => vs12.name)]),
                                childComp(
                                    _HeadlessWidget1,
                                    (vs12) => ({ itemId: vs12._id }),
                                    refWidgetAr0(),
                                ),
                            ]),
                        ]);
                    },
                ),
                adoptElement('S0/0/2', {}, [], refAddButton()),
                adoptElement('S0/0/3', {}, [], refRemoveButton()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
