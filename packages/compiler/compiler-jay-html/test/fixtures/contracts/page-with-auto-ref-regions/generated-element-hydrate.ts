import {
    JayElement,
    RenderElement,
    ReferencesManager,
    ComponentRefsImpl,
    ConstructContext,
    HTMLElementProxy,
    childComp,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    childCompHydrate,
} from '@jay-framework/runtime';
import { makeHeadlessInstanceComponent } from '@jay-framework/stack-client-runtime';
import {
    GalleryViewState,
    GalleryRefs,
    GalleryInteractiveViewState,
} from './gallery/gallery.jay-contract';
import { gallery } from './gallery/gallery';
import { CardViewState, CardRefs, CardInteractiveViewState } from './card/card.jay-contract';
import { card } from './card/card';

export interface PageWithAutoRefRegionsViewState {
    pageTitle: string;
}

export interface PageWithAutoRefRegionsElementRefs {}

export type PageWithAutoRefRegionsSlowViewState = {};
export type PageWithAutoRefRegionsFastViewState = PageWithAutoRefRegionsViewState;
export type PageWithAutoRefRegionsInteractiveViewState = PageWithAutoRefRegionsViewState;

export type PageWithAutoRefRegionsElement = JayElement<
    PageWithAutoRefRegionsViewState,
    PageWithAutoRefRegionsElementRefs
>;
export type PageWithAutoRefRegionsElementRender = RenderElement<
    PageWithAutoRefRegionsViewState,
    PageWithAutoRefRegionsElementRefs,
    PageWithAutoRefRegionsElement
>;
export type PageWithAutoRefRegionsElementPreRender = [
    PageWithAutoRefRegionsElementRefs,
    PageWithAutoRefRegionsElementRender,
];
export type PageWithAutoRefRegionsContract = JayContract<
    PageWithAutoRefRegionsViewState,
    PageWithAutoRefRegionsElementRefs,
    PageWithAutoRefRegionsSlowViewState,
    PageWithAutoRefRegionsFastViewState,
    PageWithAutoRefRegionsInteractiveViewState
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
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S1/0', {}, [adoptElement('S1/0/0', {}, [], refNext())]),
        ) as _HeadlessGallery0Element;
    return [refManager.getPublicAPI() as GalleryRefs, render];
}
const _HeadlessGallery0 = makeHeadlessInstanceComponent(
    _headlessGallery0HydrateRender,
    gallery,
    'S0/0/gallery:AR0',
);

// Hydrate inline template for headless component: card #1
type _HeadlessCard1Element = JayElement<CardInteractiveViewState, CardRefs>;
type _HeadlessCard1ElementRender = RenderElement<
    CardInteractiveViewState,
    CardRefs,
    _HeadlessCard1Element
>;
type _HeadlessCard1ElementPreRender = [CardRefs, _HeadlessCard1ElementRender];

function _headlessCard1HydrateRender(
    options?: RenderElementOptions,
): _HeadlessCard1ElementPreRender {
    const [refManager, [refCardAction, refDismiss]] = ReferencesManager.for(
        options,
        ['cardAction', 'dismiss'],
        [],
        [],
        [],
    );
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S2/0', {}, [
                adoptText((vs) => vs.heading, 'S2/0/0'),
                adoptElement('S2/0/1', {}, [], refCardAction()),
                adoptElement('S2/0/2', {}, [], refDismiss()),
            ]),
        ) as _HeadlessCard1Element;
    return [refManager.getPublicAPI() as CardRefs, render];
}
const _HeadlessCard1 = makeHeadlessInstanceComponent(
    _headlessCard1HydrateRender,
    card,
    'S0/0/card:AR0',
    ['dismiss'],
);

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): PageWithAutoRefRegionsElementPreRender {
    const [refManager, [refGalleryAr0, refCardAr0]] = ReferencesManager.for(
        options,
        [],
        [],
        ['galleryAr0', 'cardAr0'],
        [],
    );
    const [refCardAr0FreeRefManager] = ReferencesManager.for(options, ['dismiss'], [], [], []);
    (refManager.get('cardAr0') as ComponentRefsImpl<any, any>).setFreeRefManager(
        refCardAr0FreeRefManager,
    );
    const render = (viewState: PageWithAutoRefRegionsViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText((vs) => vs.pageTitle, 'S0/0/0'),
                childCompHydrate(
                    _HeadlessGallery0,
                    (vs: PageWithAutoRefRegionsViewState) => ({}),
                    'S1/0',
                    refGalleryAr0(),
                ),
                childCompHydrate(
                    _HeadlessCard1,
                    (vs: PageWithAutoRefRegionsViewState) => ({ heading: 'Plain' }),
                    'S2/0',
                    refCardAr0(),
                    refCardAr0FreeRefManager,
                ),
            ]),
        ) as PageWithAutoRefRegionsElement;
    return [refManager.getPublicAPI() as PageWithAutoRefRegionsElementRefs, render];
}
