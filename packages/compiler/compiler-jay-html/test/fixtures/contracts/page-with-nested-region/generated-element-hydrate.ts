import {
    BaseJayElement,
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    childComp,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    childCompHydrate,
    hydrateForEach,
    adoptDynamicElement,
} from '@jay-framework/runtime';
import { makeHeadlessInstanceComponent } from '@jay-framework/stack-client-runtime';
import {
    ShelfViewState,
    ShelfRefs,
    ProductOfShelfViewState,
    ShelfInteractiveViewState,
} from './shelf/shelf.jay-contract';
import { shelf } from './shelf/shelf';
import {
    GalleryViewState,
    GalleryRefs,
    GalleryInteractiveViewState,
} from './gallery/gallery.jay-contract';
import { gallery } from './gallery/gallery';

export interface PageWithNestedRegionViewState {
    pageTitle: string;
}

export interface PageWithNestedRegionElementRefs {}

export type PageWithNestedRegionSlowViewState = {};
export type PageWithNestedRegionFastViewState = PageWithNestedRegionViewState;
export type PageWithNestedRegionInteractiveViewState = PageWithNestedRegionViewState;

export type PageWithNestedRegionElement = JayElement<
    PageWithNestedRegionViewState,
    PageWithNestedRegionElementRefs
>;
export type PageWithNestedRegionElementRender = RenderElement<
    PageWithNestedRegionViewState,
    PageWithNestedRegionElementRefs,
    PageWithNestedRegionElement
>;
export type PageWithNestedRegionElementPreRender = [
    PageWithNestedRegionElementRefs,
    PageWithNestedRegionElementRender,
];
export type PageWithNestedRegionContract = JayContract<
    PageWithNestedRegionViewState,
    PageWithNestedRegionElementRefs,
    PageWithNestedRegionSlowViewState,
    PageWithNestedRegionFastViewState,
    PageWithNestedRegionInteractiveViewState
>;

// Hydrate inline template for headless component: gallery #1
type _HeadlessGallery1Element = JayElement<GalleryInteractiveViewState, GalleryRefs>;
type _HeadlessGallery1ElementRender = RenderElement<
    GalleryInteractiveViewState,
    GalleryRefs,
    _HeadlessGallery1Element
>;
type _HeadlessGallery1ElementPreRender = [GalleryRefs, _HeadlessGallery1ElementRender];

function _headlessGallery1HydrateRender(
    options?: RenderElementOptions,
): _HeadlessGallery1ElementPreRender {
    const [refManager, [refNext]] = ReferencesManager.for(options, ['next'], [], [], []);
    const create_S2_0_0 = (vs1: ProductOfShelfViewState): BaseJayElement<ProductOfShelfViewState> =>
        e('figure', {}, [dt((vs1) => vs1.name)]);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptDynamicElement('S2/0', {}, [
                hydrateForEach(
                    (vs: GalleryViewState, _p1: ShelfViewState) => _p1.products,
                    '_id',
                    'S2/0/0',
                    (vs1: ProductOfShelfViewState) => [],
                    create_S2_0_0,
                ),
                adoptElement('S2/0/1', {}, [], refNext()),
            ]),
        ) as _HeadlessGallery1Element;
    return [refManager.getPublicAPI() as GalleryRefs, render];
}
const _HeadlessGallery1 = makeHeadlessInstanceComponent(
    _headlessGallery1HydrateRender,
    gallery,
    'S1/0/gallery:AR0',
);

// Hydrate inline template for headless component: shelf #0
type _HeadlessShelf0Element = JayElement<ShelfInteractiveViewState, ShelfRefs>;
type _HeadlessShelf0ElementRender = RenderElement<
    ShelfInteractiveViewState,
    ShelfRefs,
    _HeadlessShelf0Element
>;
type _HeadlessShelf0ElementPreRender = [ShelfRefs, _HeadlessShelf0ElementRender];

function _headlessShelf0HydrateRender(
    options?: RenderElementOptions,
): _HeadlessShelf0ElementPreRender {
    const [refManager, [refGalleryAr0]] = ReferencesManager.for(
        options,
        [],
        [],
        ['galleryAr0'],
        [],
    );
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S1/0', {}, [
                childCompHydrate(
                    _HeadlessGallery1,
                    (vs: ShelfViewState) => ({ __parentContext: vs }),
                    'S2/0',
                    refGalleryAr0(),
                ),
            ]),
        ) as _HeadlessShelf0Element;
    return [refManager.getPublicAPI() as ShelfRefs, render];
}
const _HeadlessShelf0 = makeHeadlessInstanceComponent(
    _headlessShelf0HydrateRender,
    shelf,
    'S0/0/shelf:AR0',
);

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): PageWithNestedRegionElementPreRender {
    const [refManager, [refShelfAr0]] = ReferencesManager.for(options, [], [], ['shelfAr0'], []);
    const render = (viewState: PageWithNestedRegionViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText((vs) => vs.pageTitle, 'S0/0/0'),
                childCompHydrate(
                    _HeadlessShelf0,
                    (vs: PageWithNestedRegionViewState) => ({}),
                    'S1/0',
                    refShelfAr0(),
                ),
            ]),
        ) as PageWithNestedRegionElement;
    return [refManager.getPublicAPI() as PageWithNestedRegionElementRefs, render];
}
