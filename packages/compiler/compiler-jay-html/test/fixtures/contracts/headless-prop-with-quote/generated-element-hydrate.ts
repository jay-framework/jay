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
} from '@jay-framework/runtime';
import { makeHeadlessInstanceComponent } from '@jay-framework/stack-client-runtime';
import {
    CardViewState,
    CardRefs,
    CardInteractiveViewState,
} from '../page-with-coded-region/card/card.jay-contract';
import { card } from '../page-with-coded-region/card/card';

export interface HeadlessPropWithQuoteViewState {
    pageTitle: string;
}

export interface HeadlessPropWithQuoteElementRefs {
    productCard: CardRefs;
}

export type HeadlessPropWithQuoteSlowViewState = {};
export type HeadlessPropWithQuoteFastViewState = HeadlessPropWithQuoteViewState;
export type HeadlessPropWithQuoteInteractiveViewState = HeadlessPropWithQuoteViewState;

export type HeadlessPropWithQuoteElement = JayElement<
    HeadlessPropWithQuoteViewState,
    HeadlessPropWithQuoteElementRefs
>;
export type HeadlessPropWithQuoteElementRender = RenderElement<
    HeadlessPropWithQuoteViewState,
    HeadlessPropWithQuoteElementRefs,
    HeadlessPropWithQuoteElement
>;
export type HeadlessPropWithQuoteElementPreRender = [
    HeadlessPropWithQuoteElementRefs,
    HeadlessPropWithQuoteElementRender,
];
export type HeadlessPropWithQuoteContract = JayContract<
    HeadlessPropWithQuoteViewState,
    HeadlessPropWithQuoteElementRefs,
    HeadlessPropWithQuoteSlowViewState,
    HeadlessPropWithQuoteFastViewState,
    HeadlessPropWithQuoteInteractiveViewState
>;

// Hydrate inline template for headless component: card #0
type _HeadlessCard0Element = JayElement<CardInteractiveViewState, CardRefs>;
type _HeadlessCard0ElementRender = RenderElement<
    CardInteractiveViewState,
    CardRefs,
    _HeadlessCard0Element
>;
type _HeadlessCard0ElementPreRender = [CardRefs, _HeadlessCard0ElementRender];

function _headlessCard0HydrateRender(
    options?: RenderElementOptions,
): _HeadlessCard0ElementPreRender {
    const [refManager, [refCardAction]] = ReferencesManager.for(
        options,
        ['cardAction'],
        [],
        [],
        [],
    );
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S1/0', {}, [
                adoptText('S1/0/0/0', (vs) => vs.heading),
                adoptElement('S1/0/0/1', {}, [], refCardAction()),
            ]),
        ) as _HeadlessCard0Element;
    return [refManager.getPublicAPI() as CardRefs, render];
}
const _HeadlessCard0 = makeHeadlessInstanceComponent(
    _headlessCard0HydrateRender,
    card,
    'S0/0/card:productCard',
);

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): HeadlessPropWithQuoteElementPreRender {
    const [refManager, [refProductCard]] = ReferencesManager.for(
        options,
        [],
        [],
        ['productCard'],
        [],
    );
    const render = (viewState: HeadlessPropWithQuoteViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText('S0/0/0', (vs) => vs.pageTitle),
                childCompHydrate(
                    _HeadlessCard0,
                    (vs: HeadlessPropWithQuoteViewState) => ({ heading: "the product's \\ path" }),
                    'S1/0',
                    refProductCard(),
                ),
            ]),
        ) as HeadlessPropWithQuoteElement;
    return [refManager.getPublicAPI() as HeadlessPropWithQuoteElementRefs, render];
}
