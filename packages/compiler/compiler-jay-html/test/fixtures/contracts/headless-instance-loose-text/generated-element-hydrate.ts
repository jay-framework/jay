import {
    JayElement,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    childComp,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    childCompHydrate,
    adoptDynamicElement,
} from '@jay-framework/runtime';
import { makeHeadlessInstanceComponent } from '@jay-framework/stack-client-runtime';
import {
    ProductCardViewState,
    ProductCardRefs,
    ProductCardInteractiveViewState,
} from '../product-card/product-card.jay-contract';
import { productCard } from '../product-card/product-card';

export interface HeadlessInstanceLooseTextViewState {
    pageTitle: string;
}

export interface HeadlessInstanceLooseTextElementRefs {}

export type HeadlessInstanceLooseTextSlowViewState = {};
export type HeadlessInstanceLooseTextFastViewState = HeadlessInstanceLooseTextViewState;
export type HeadlessInstanceLooseTextInteractiveViewState = HeadlessInstanceLooseTextViewState;

export type HeadlessInstanceLooseTextElement = JayElement<
    HeadlessInstanceLooseTextViewState,
    HeadlessInstanceLooseTextElementRefs
>;
export type HeadlessInstanceLooseTextElementRender = RenderElement<
    HeadlessInstanceLooseTextViewState,
    HeadlessInstanceLooseTextElementRefs,
    HeadlessInstanceLooseTextElement
>;
export type HeadlessInstanceLooseTextElementPreRender = [
    HeadlessInstanceLooseTextElementRefs,
    HeadlessInstanceLooseTextElementRender,
];
export type HeadlessInstanceLooseTextContract = JayContract<
    HeadlessInstanceLooseTextViewState,
    HeadlessInstanceLooseTextElementRefs,
    HeadlessInstanceLooseTextSlowViewState,
    HeadlessInstanceLooseTextFastViewState,
    HeadlessInstanceLooseTextInteractiveViewState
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
            adoptDynamicElement('S1/0', {}, [
                adoptText((vs) => ` Price: ${vs.price} `, 'S1/0/t0'),
                adoptElement('S1/0/0', {}, [], refAddToCart()),
            ]),
        ) as _HeadlessProductCard0Element;
    return [refManager.getPublicAPI() as ProductCardRefs, render];
}
const _HeadlessProductCard0 = makeHeadlessInstanceComponent(
    _headlessProductCard0HydrateRender,
    productCard,
    'S0/0/product-card:AR0',
);

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): HeadlessInstanceLooseTextElementPreRender {
    const [refManager, [refProductCardAr0]] = ReferencesManager.for(
        options,
        [],
        [],
        ['productCardAr0'],
        [],
    );
    const render = (viewState: HeadlessInstanceLooseTextViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText((vs) => vs.pageTitle, 'S0/0/0'),
                childCompHydrate(
                    _HeadlessProductCard0,
                    (vs: HeadlessInstanceLooseTextViewState) => ({ productId: 'prod-hero' }),
                    'S1/0',
                    refProductCardAr0(),
                ),
            ]),
        ) as HeadlessInstanceLooseTextElement;
    return [refManager.getPublicAPI() as HeadlessInstanceLooseTextElementRefs, render];
}
