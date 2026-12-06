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

// Inline template for headless component: card #0
type _HeadlessCard0Element = JayElement<CardInteractiveViewState, CardRefs>;
type _HeadlessCard0ElementRender = RenderElement<
    CardInteractiveViewState,
    CardRefs,
    _HeadlessCard0Element
>;
type _HeadlessCard0ElementPreRender = [CardRefs, _HeadlessCard0ElementRender];

function _headlessCard0Render(options?: RenderElementOptions): _HeadlessCard0ElementPreRender {
    const [refManager, [refCardAction]] = ReferencesManager.for(
        options,
        ['cardAction'],
        [],
        [],
        [],
    );
    const render = (viewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', { class: 'productCard', style: { cssText: 'display: contents' } }, [
                e('div', { class: 'card' }, [
                    e('h2', {}, [dt((vs) => vs.heading)]),
                    e('button', {}, ['Action'], refCardAction()),
                ]),
            ]),
        ) as _HeadlessCard0Element;
    return [refManager.getPublicAPI() as CardRefs, render];
}

const _HeadlessCard0 = makeHeadlessInstanceComponent(
    _headlessCard0Render,
    card,
    'S0/0/card:productCard',
);

export function render(options?: RenderElementOptions): HeadlessPropWithQuoteElementPreRender {
    const [refManager, [refProductCard]] = ReferencesManager.for(
        options,
        [],
        [],
        ['productCard'],
        [],
    );
    const render = (viewState: HeadlessPropWithQuoteViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', {}, [
                e('h1', {}, [dt((vs) => vs.pageTitle)]),
                childComp(
                    _HeadlessCard0,
                    (vs: HeadlessPropWithQuoteViewState) => ({ heading: "the product's \\ path" }),
                    refProductCard(),
                ),
            ]),
        ) as HeadlessPropWithQuoteElement;
    return [refManager.getPublicAPI() as HeadlessPropWithQuoteElementRefs, render];
}
