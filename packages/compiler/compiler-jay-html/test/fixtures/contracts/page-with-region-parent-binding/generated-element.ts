import {
    JayElement,
    element as e,
    dynamicText as dt,
    dynamicAttribute as da,
    RenderElement,
    ReferencesManager,
    conditional as c,
    dynamicElement as de,
    forEach,
    ConstructContext,
    childComp,
    RenderElementOptions,
    JayContract,
} from '@jay-framework/runtime';
import { makeHeadlessInstanceComponent } from '@jay-framework/stack-client-runtime';
import {
    GalleryViewState,
    GalleryRefs,
    GalleryInteractiveViewState,
    GalleryRepeatedRefs,
} from './gallery/gallery.jay-contract';
import { gallery } from './gallery/gallery';

export interface ImageOfPageWithRegionParentBindingViewState {
    _id: string;
    url: string;
}

export interface VariantOfPageWithRegionParentBindingViewState {
    id: string;
    variantName: string;
}

export interface PageWithRegionParentBindingViewState {
    productName: string;
    stockLabel: string;
    onSale: boolean;
    images: Array<ImageOfPageWithRegionParentBindingViewState>;
    variants: Array<VariantOfPageWithRegionParentBindingViewState>;
}

export interface PageWithRegionParentBindingElementRefs {
    gallery: GalleryRefs;
}

export type PageWithRegionParentBindingSlowViewState = {};
export type PageWithRegionParentBindingFastViewState = PageWithRegionParentBindingViewState;
export type PageWithRegionParentBindingInteractiveViewState = PageWithRegionParentBindingViewState;

export type PageWithRegionParentBindingElement = JayElement<
    PageWithRegionParentBindingViewState,
    PageWithRegionParentBindingElementRefs
>;
export type PageWithRegionParentBindingElementRender = RenderElement<
    PageWithRegionParentBindingViewState,
    PageWithRegionParentBindingElementRefs,
    PageWithRegionParentBindingElement
>;
export type PageWithRegionParentBindingElementPreRender = [
    PageWithRegionParentBindingElementRefs,
    PageWithRegionParentBindingElementRender,
];
export type PageWithRegionParentBindingContract = JayContract<
    PageWithRegionParentBindingViewState,
    PageWithRegionParentBindingElementRefs,
    PageWithRegionParentBindingSlowViewState,
    PageWithRegionParentBindingFastViewState,
    PageWithRegionParentBindingInteractiveViewState
>;

// Inline template for headless component: gallery #0
type _HeadlessGallery0Element = JayElement<GalleryInteractiveViewState, GalleryRefs>;
type _HeadlessGallery0ElementRender = RenderElement<
    GalleryInteractiveViewState,
    GalleryRefs,
    _HeadlessGallery0Element
>;
type _HeadlessGallery0ElementPreRender = [GalleryRefs, _HeadlessGallery0ElementRender];

function _headlessGallery0Render(
    options?: RenderElementOptions,
): _HeadlessGallery0ElementPreRender {
    const [refManager, [refNext]] = ReferencesManager.for(options, ['next'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', { class: 'gallery', style: { cssText: 'display: contents' } }, [
                de(
                    'div',
                    {
                        class: 'gallery',
                        'data-product': da(
                            (vs: GalleryViewState, _p1: PageWithRegionParentBindingViewState) =>
                                _p1.productName,
                        ),
                    },
                    [
                        e('h2', {}, [
                            dt(
                                (vs: GalleryViewState, _p1: PageWithRegionParentBindingViewState) =>
                                    `${vs.galleryTitle} of ${_p1.productName}`,
                            ),
                        ]),
                        e('span', { class: 'stock' }, [
                            dt(
                                (vs: GalleryViewState, _p1: PageWithRegionParentBindingViewState) =>
                                    _p1.stockLabel,
                            ),
                        ]),
                        c(
                            (vs: GalleryViewState, _p1: PageWithRegionParentBindingViewState) =>
                                _p1.onSale,
                            () => e('span', { class: 'sale' }, ['On sale']),
                        ),
                        forEach(
                            (vs: GalleryViewState, _p1: PageWithRegionParentBindingViewState) =>
                                _p1.images,
                            (vs1: ImageOfPageWithRegionParentBindingViewState) => {
                                return e('img', { src: da((vs1) => vs1.url) }, []);
                            },
                            '_id',
                        ),
                        e('button', {}, ['Next'], refNext()),
                    ],
                ),
            ]),
        ) as _HeadlessGallery0Element;
    return [refManager.getPublicAPI() as GalleryRefs, render];
}

const _HeadlessGallery0 = makeHeadlessInstanceComponent(
    _headlessGallery0Render,
    gallery,
    'S0/0/gallery:gallery',
);

// Inline template for headless component: gallery #1
type _HeadlessGallery1Element = JayElement<GalleryInteractiveViewState, GalleryRefs>;
type _HeadlessGallery1ElementRender = RenderElement<
    GalleryInteractiveViewState,
    GalleryRefs,
    _HeadlessGallery1Element
>;
type _HeadlessGallery1ElementPreRender = [GalleryRefs, _HeadlessGallery1ElementRender];

function _headlessGallery1Render(
    options?: RenderElementOptions,
): _HeadlessGallery1ElementPreRender {
    const [refManager, [refNext]] = ReferencesManager.for(options, ['next'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('h3', {}, [
                dt(
                    (vs: GalleryViewState, _p1: VariantOfPageWithRegionParentBindingViewState) =>
                        `${vs.galleryTitle} for ${_p1.variantName}`,
                ),
            ]),
        ) as _HeadlessGallery1Element;
    return [refManager.getPublicAPI() as GalleryRefs, render];
}

const _HeadlessGallery1 = makeHeadlessInstanceComponent(
    _headlessGallery1Render,
    gallery,
    (dataIds) => [...dataIds, 'gallery:AR0'].toString(),
);

export function render(
    options?: RenderElementOptions,
): PageWithRegionParentBindingElementPreRender {
    const [variantsRefManager, [refGalleryAr0]] = ReferencesManager.for(
        options,
        [],
        [],
        [],
        ['galleryAr0'],
    );
    const [refManager, [refGallery]] = ReferencesManager.for(options, [], [], ['gallery'], [], {
        variants: variantsRefManager,
    });
    const render = (viewState: PageWithRegionParentBindingViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            de('div', {}, [
                e('h1', {}, [dt((vs) => vs.productName)]),
                childComp(
                    _HeadlessGallery0,
                    (vs: PageWithRegionParentBindingViewState) => ({ __parentContext: vs }),
                    refGallery(),
                ),
                forEach(
                    (vs: PageWithRegionParentBindingViewState) => vs.variants,
                    (vs1: VariantOfPageWithRegionParentBindingViewState) => {
                        return e('section', {}, [
                            childComp(
                                _HeadlessGallery1,
                                (vs1: VariantOfPageWithRegionParentBindingViewState) => ({
                                    __parentContext: vs1,
                                }),
                                refGalleryAr0(),
                            ),
                        ]);
                    },
                    'id',
                ),
            ]),
        ) as PageWithRegionParentBindingElement;
    return [refManager.getPublicAPI() as PageWithRegionParentBindingElementRefs, render];
}
