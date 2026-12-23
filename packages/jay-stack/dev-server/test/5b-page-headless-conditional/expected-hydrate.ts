import {
    element as e,
    dynamicText as dt,
    ReferencesManager,
    ConstructContext,
    childComp,
    adoptText,
    adoptElement,
    childCompHydrate,
    hydrateConditional,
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
            adoptElement('S1/0', {}, [
                adoptText((vs) => vs.value, 'S1/0/1'),
                adoptElement('S1/0/2', {}, [], refIncrement()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessWidget0 = makeHeadlessInstanceComponent(
    _headlessWidget0HydrateRender,
    widget,
    'S0/0/widget:AR0',
);
function _headlessWidget0Render(options) {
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
const _HeadlessWidget0Create = makeHeadlessInstanceComponent(
    _headlessWidget0Render,
    widget,
    'S0/0/widget:AR0',
);
export function hydrate(rootElement, options) {
    const [refManager, [refToggleButton, refWidgetAr0]] = ReferencesManager.for(
        options,
        ['toggleButton'],
        [],
        ['widgetAr0'],
        [],
    );
    const create_S0_0_1 = () => e('p', {}, ['Widget hidden']);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptElement('S0/0/0', {}, []),
                hydrateConditional(
                    (vs) => vs.showWidget,
                    () =>
                        childCompHydrate(
                            _HeadlessWidget0,
                            (vs) => ({ itemId: '1' }),
                            'S1/0',
                            refWidgetAr0(),
                        ),
                    () =>
                        childComp(
                            _HeadlessWidget0Create,
                            (vs) => ({ itemId: '1' }),
                            refWidgetAr0(),
                        ),
                    'S0/0/widget:AR0',
                ),
                hydrateConditional(
                    (vs) => !vs.showWidget,
                    () => adoptElement('S0/0/1', {}, []),
                    create_S0_0_1,
                    'S0/0/1',
                ),
                adoptElement('S0/0/2', {}, [], refToggleButton()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
