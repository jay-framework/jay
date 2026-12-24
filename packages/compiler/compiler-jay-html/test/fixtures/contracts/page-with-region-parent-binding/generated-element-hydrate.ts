import {
    BaseJayElement,
    JayElement,
    element as e,
    dynamicText as dt,
    dynamicAttribute as da,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    childComp,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    childCompHydrate,
    hydrateConditional,
    hydrateForEach,
    adoptDynamicElement,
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

// Hydrate inline template for headless component: gallery #0
type _HeadlessGallery0Element = JayElement<GalleryInteractiveViewState, GalleryRefs>;
type _HeadlessGallery0ElementRender = RenderElement<
    GalleryInteractiveViewState,
    GalleryRefs,
    _HeadlessGallery0Element
>;
type _HeadlessGallery0ElementPreRender = [GalleryRefs, _HeadlessGallery0ElementRender];

function _headlessGallery0HydrateRender(
    options?: RenderElementOptions,
): _HeadlessGallery0ElementPreRender {
    const [refManager, [refNext]] = ReferencesManager.for(options, ['next'], [], [], []);
    const create_S1_0_0_2 = (): BaseJayElement<GalleryViewState> =>
        e('span', { class: 'sale' }, ['On sale']);
    const create_S1_0_0_3 = (
        vs1: ImageOfPageWithRegionParentBindingViewState,
    ): BaseJayElement<ImageOfPageWithRegionParentBindingViewState> =>
        e('img', { src: da((vs1) => vs1.url) }, []);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S1/0', {}, [
                adoptDynamicElement(
                    'S1/0/0',
                    {
                        'data-product': da(
                            (vs: GalleryViewState, _p1: PageWithRegionParentBindingViewState) =>
                                _p1.productName,
                        ),
                    },
                    [
                        adoptText(
                            (vs: GalleryViewState, _p1: PageWithRegionParentBindingViewState) =>
                                `${vs.galleryTitle} of ${_p1.productName}`,
                            'S1/0/0/0',
                        ),
                        adoptText(
                            (vs: GalleryViewState, _p1: PageWithRegionParentBindingViewState) =>
                                _p1.stockLabel,
                            'S1/0/0/1',
                        ),
                        hydrateConditional(
                            (vs: GalleryViewState, _p1: PageWithRegionParentBindingViewState) =>
                                _p1.onSale,
                            () => adoptElement('S1/0/0/2', {}, []),
                            create_S1_0_0_2,
                            'S1/0/0/2',
                        ),
                        hydrateForEach(
                            (vs: GalleryViewState, _p1: PageWithRegionParentBindingViewState) =>
                                _p1.images,
                            '_id',
                            'S1/0/0/3',
                            (vs1: ImageOfPageWithRegionParentBindingViewState) => [
                                adoptElement('S1/0/0/3', { src: da((vs1) => vs1.url) }, []),
                            ],
                            create_S1_0_0_3,
                        ),
                        adoptElement('S1/0/0/4', {}, [], refNext()),
                    ],
                ),
            ]),
        ) as _HeadlessGallery0Element;
    return [refManager.getPublicAPI() as GalleryRefs, render];
}
const _HeadlessGallery0 = makeHeadlessInstanceComponent(
    _headlessGallery0HydrateRender,
    gallery,
    'S0/0/gallery:gallery',
);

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
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptText(
                (vs: GalleryViewState, _p1: VariantOfPageWithRegionParentBindingViewState) =>
                    `${vs.galleryTitle} for ${_p1.variantName}`,
                'S4/0',
            ),
        ) as _HeadlessGallery1Element;
    return [refManager.getPublicAPI() as GalleryRefs, render];
}
const _HeadlessGallery1Adopt = makeHeadlessInstanceComponent(
    _headlessGallery1HydrateRender,
    gallery,
    (dataIds) => [...dataIds, 'gallery:AR0'].toString(),
);

// Inline template for headless component: gallery #2
type _HeadlessGallery2Element = JayElement<GalleryInteractiveViewState, GalleryRefs>;
type _HeadlessGallery2ElementRender = RenderElement<
    GalleryInteractiveViewState,
    GalleryRefs,
    _HeadlessGallery2Element
>;
type _HeadlessGallery2ElementPreRender = [GalleryRefs, _HeadlessGallery2ElementRender];

function _headlessGallery2Render(
    options?: RenderElementOptions,
): _HeadlessGallery2ElementPreRender {
    const [refManager, [refNext]] = ReferencesManager.for(options, ['next'], [], [], []);
    const render = (viewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('h3', {}, [
                dt(
                    (vs: GalleryViewState, _p1: VariantOfPageWithRegionParentBindingViewState) =>
                        `${vs.galleryTitle} for ${_p1.variantName}`,
                ),
            ]),
        ) as _HeadlessGallery2Element;
    return [refManager.getPublicAPI() as GalleryRefs, render];
}

const _HeadlessGallery2 = makeHeadlessInstanceComponent(
    _headlessGallery2Render,
    gallery,
    (dataIds) => [...dataIds, 'gallery:AR0'].toString(),
);

export function hydrate(
    rootElement: Element,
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
    const create_S0_0_1 = (
        vs1: VariantOfPageWithRegionParentBindingViewState,
    ): BaseJayElement<VariantOfPageWithRegionParentBindingViewState> =>
        e('section', {}, [
            childComp(
                _HeadlessGallery2,
                (vs1: VariantOfPageWithRegionParentBindingViewState) => ({ __parentContext: vs1 }),
                refGalleryAr0(),
            ),
        ]);
    const render = (viewState: PageWithRegionParentBindingViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptText((vs) => vs.productName, 'S0/0/0'),
                childCompHydrate(
                    _HeadlessGallery0,
                    (vs: PageWithRegionParentBindingViewState) => ({ __parentContext: vs }),
                    'S1/0',
                    refGallery(),
                ),
                hydrateForEach(
                    (vs: PageWithRegionParentBindingViewState) => vs.variants,
                    'id',
                    'S0/0/1',
                    (vs1: VariantOfPageWithRegionParentBindingViewState) => [
                        childCompHydrate(
                            _HeadlessGallery1Adopt,
                            (vs1: VariantOfPageWithRegionParentBindingViewState) => ({
                                __parentContext: vs1,
                            }),
                            'S4/0',
                            refGalleryAr0(),
                        ),
                    ],
                    create_S0_0_1,
                ),
            ]),
        ) as PageWithRegionParentBindingElement;
    return [refManager.getPublicAPI() as PageWithRegionParentBindingElementRefs, render];
}
