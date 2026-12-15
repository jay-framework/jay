import {
    element as e,
    dynamicText as dt,
    ReferencesManager,
    ConstructContext,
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
import { widget, shelf, gallery } from '/plugin';
function _headlessWidget0HydrateRender(options) {
    const [refManager, [refIncrement]] = ReferencesManager.for(options, ['increment'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S1/0', {}, [
                adoptText((vs) => vs.value, 'S1/0/0'),
                adoptElement('S1/0/1', {}, [], refIncrement()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessWidget0 = makeHeadlessInstanceComponent(
    _headlessWidget0HydrateRender,
    widget,
    'S0/0/widget:AR0',
);
function _headlessGallery2HydrateRender(options) {
    const [refManager, [refNext]] = ReferencesManager.for(options, ['next'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptDynamicElement('S3/0', {}, [
                hydrateForEach(
                    (vs, _p1) => _p1.products,
                    '_id',
                    'S3/0/0',
                    (vs1) => [],
                    (vs1) => {
                        return e('figure', {}, [dt((vs12) => vs12.name)]);
                    },
                ),
                adoptText((vs) => vs.selectedIndex, 'S3/0/1'),
                adoptElement('S3/0/2', {}, [], refNext()),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessGallery2 = makeHeadlessInstanceComponent(
    _headlessGallery2HydrateRender,
    gallery,
    'S2/0/gallery:AR0',
);
function _headlessShelf1HydrateRender(options) {
    const [refManager, [refDismiss, refGalleryAr0]] = ReferencesManager.for(
        options,
        ['dismiss'],
        [],
        ['galleryAr0'],
        [],
    );
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S2/0', {}, [
                adoptElement('S2/0/0', {}, [], refDismiss()),
                childCompHydrate(
                    _HeadlessGallery2,
                    (vs) => ({ __parentContext: vs }),
                    'S3/0',
                    refGalleryAr0(),
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
const _HeadlessShelf1 = makeHeadlessInstanceComponent(
    _headlessShelf1HydrateRender,
    shelf,
    'S0/0/shelf:AR0',
    ['dismiss'],
);
export function hydrate(rootElement, options) {
    const [refManager, [refWidgetAr0, refShelfAr0]] = ReferencesManager.for(
        options,
        [],
        [],
        ['widgetAr0', 'shelfAr0'],
        [],
    );
    const [refShelfAr0FreeRefManager] = ReferencesManager.for(options, ['dismiss'], [], [], []);
    refManager.get('shelfAr0').setFreeRefManager(refShelfAr0FreeRefManager);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                childCompHydrate(
                    _HeadlessWidget0,
                    (vs) => ({ itemId: '1' }),
                    'S1/0',
                    refWidgetAr0(),
                ),
                childCompHydrate(
                    _HeadlessShelf1,
                    (vs) => ({}),
                    'S2/0',
                    refShelfAr0(),
                    refShelfAr0FreeRefManager,
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
