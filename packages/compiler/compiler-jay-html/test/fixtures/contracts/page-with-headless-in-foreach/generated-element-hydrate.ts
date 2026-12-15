import {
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
    ProductCardViewState,
    ProductCardRefs,
    ProductCardInteractiveViewState,
    ProductCardRepeatedRefs,
} from '../product-card/product-card.jay-contract';
import { productCard } from '../product-card/product-card';

export interface ProductOfPageWithHeadlessInForeachViewState {
    _id: string;
}

export interface PageWithHeadlessInForeachViewState {
    pageTitle: string;
    products: Array<ProductOfPageWithHeadlessInForeachViewState>;
}

export interface PageWithHeadlessInForeachElementRefs {}

export type PageWithHeadlessInForeachSlowViewState = {};
export type PageWithHeadlessInForeachFastViewState = PageWithHeadlessInForeachViewState;
export type PageWithHeadlessInForeachInteractiveViewState = PageWithHeadlessInForeachViewState;

export type PageWithHeadlessInForeachElement = JayElement<
    PageWithHeadlessInForeachViewState,
    PageWithHeadlessInForeachElementRefs
>;
export type PageWithHeadlessInForeachElementRender = RenderElement<
    PageWithHeadlessInForeachViewState,
    PageWithHeadlessInForeachElementRefs,
    PageWithHeadlessInForeachElement
>;
export type PageWithHeadlessInForeachElementPreRender = [
    PageWithHeadlessInForeachElementRefs,
    PageWithHeadlessInForeachElementRender,
];
export type PageWithHeadlessInForeachContract = JayContract<
    PageWithHeadlessInForeachViewState,
    PageWithHeadlessInForeachElementRefs,
    PageWithHeadlessInForeachSlowViewState,
    PageWithHeadlessInForeachFastViewState,
    PageWithHeadlessInForeachInteractiveViewState
>;

// Hydrate inline template for headless component: product-card #0
type _HeadlessProductCard0Element = JayElement<ProductCardInteractiveViewState, ProductCardRefs>;
type _HeadlessProductCard0ElementRender = RenderElement<
    ProductCardInteractiveViewState,
    ProductCardRefs,
    _HeadlessProductCard0Element
>;
type _HeadlessProductCard0ElementPreRender = [ProductCardRefs, _HeadlessProductCard0ElementRender];

function _headlessProductCard0HydrateRender(
    options?: RenderElementOptions,
): _HeadlessProductCard0ElementPreRender {
    const [refManager, [refAddToCart]] = ReferencesManager.for(
        options,
        ['add to cart'],
        [],
        [],
        [],
    );
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S2/0', {}, [
                adoptText((vs) => vs.price, 'S2/0/1'),
                adoptElement('S2/0/2', {}, [], refAddToCart()),
            ]),
        ) as _HeadlessProductCard0Element;
    return [refManager.getPublicAPI() as ProductCardRefs, render];
}
const _HeadlessProductCard0Adopt = makeHeadlessInstanceComponent(
    _headlessProductCard0HydrateRender,
    productCard,
    (dataIds) => [...dataIds, 'product-card:AR0'].toString(),
);

// Inline template for headless component: product-card #1
type _HeadlessProductCard1Element = JayElement<ProductCardInteractiveViewState, ProductCardRefs>;
type _HeadlessProductCard1ElementRender = RenderElement<
    ProductCardInteractiveViewState,
    ProductCardRefs,
    _HeadlessProductCard1Element
>;
type _HeadlessProductCard1ElementPreRender = [ProductCardRefs, _HeadlessProductCard1ElementRender];

function _headlessProductCard1Render(
    options?: RenderElementOptions,
): _HeadlessProductCard1ElementPreRender {
    const [refManager, [refAddToCart]] = ReferencesManager.for(
        options,
        ['add to cart'],
        [],
        [],
        [],
    );
    const render = (viewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('article', { class: 'product-tile' }, [
                e('h2', {}, [dt((vs) => vs.name)]),
                e('span', { class: 'price' }, [dt((vs) => vs.price)]),
                e('button', {}, ['Add to Cart'], refAddToCart()),
            ]),
        ) as _HeadlessProductCard1Element;
    return [refManager.getPublicAPI() as ProductCardRefs, render];
}

const _HeadlessProductCard1 = makeHeadlessInstanceComponent(
    _headlessProductCard1Render,
    productCard,
    (dataIds) => [...dataIds, 'product-card:AR0'].toString(),
);

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): PageWithHeadlessInForeachElementPreRender {
    const [productsRefManager, [refProductCardAr0]] = ReferencesManager.for(
        options,
        [],
        [],
        [],
        ['productCardAr0'],
    );
    const [refManager, []] = ReferencesManager.for(options, [], [], [], [], {
        products: productsRefManager,
    });
    const render = (viewState: PageWithHeadlessInForeachViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptText((vs) => vs.pageTitle, 'S0/0/0'),
                hydrateForEach(
                    (vs: PageWithHeadlessInForeachViewState) => vs.products,
                    '_id',
                    'S0/0/1',
                    (vs1: ProductOfPageWithHeadlessInForeachViewState) => [
                        childCompHydrate(
                            _HeadlessProductCard0Adopt,
                            (vs1: ProductOfPageWithHeadlessInForeachViewState) => ({
                                productId: vs1._id,
                            }),
                            'S2/0',
                            refProductCardAr0(),
                        ),
                    ],
                    (vs1: ProductOfPageWithHeadlessInForeachViewState) => {
                        return e('div', { class: 'grid' }, [
                            childComp(
                                _HeadlessProductCard1,
                                (vs1: ProductOfPageWithHeadlessInForeachViewState) => ({
                                    productId: vs1._id,
                                }),
                                refProductCardAr0(),
                            ),
                        ]);
                    },
                ),
            ]),
        ) as PageWithHeadlessInForeachElement;
    return [refManager.getPublicAPI() as PageWithHeadlessInForeachElementRefs, render];
}
