import {
    BaseJayElement,
    JayElement,
    element as e,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    hydrateConditional,
    adoptDynamicElement,
} from '@jay-framework/runtime';
import { CounterViewState, CounterRefs, IsPositive } from '../counter/counter.jay-contract';

export interface PageUsingCounterViewState {
    counter?: CounterViewState;
}

export interface PageUsingCounterElementRefs {
    counter: CounterRefs;
}

export type PageUsingCounterSlowViewState = {};
export type PageUsingCounterFastViewState = PageUsingCounterViewState;
export type PageUsingCounterInteractiveViewState = PageUsingCounterViewState;

export type PageUsingCounterElement = JayElement<
    PageUsingCounterViewState,
    PageUsingCounterElementRefs
>;
export type PageUsingCounterElementRender = RenderElement<
    PageUsingCounterViewState,
    PageUsingCounterElementRefs,
    PageUsingCounterElement
>;
export type PageUsingCounterElementPreRender = [
    PageUsingCounterElementRefs,
    PageUsingCounterElementRender,
];
export type PageUsingCounterContract = JayContract<
    PageUsingCounterViewState,
    PageUsingCounterElementRefs,
    PageUsingCounterSlowViewState,
    PageUsingCounterFastViewState,
    PageUsingCounterInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): PageUsingCounterElementPreRender {
    const [counterRefManager, [refAdd, refSubtract]] = ReferencesManager.for(
        options,
        ['add', 'subtract'],
        [],
        [],
        [],
    );
    const [refManager, []] = ReferencesManager.for(options, [], [], [], [], {
        counter: counterRefManager,
    });
    const create_S0_0_3_0 = (): BaseJayElement<PageUsingCounterViewState> =>
        e('img', { src: 'positive.jpg', alt: 'positive' }, []);
    const create_S0_0_3_1 = (): BaseJayElement<PageUsingCounterViewState> =>
        e('img', { src: 'negative.jpg', alt: 'negative' }, []);
    const render = (viewState: PageUsingCounterViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText((vs) => `value: ${vs.counter?.count}`, 'S0/0/0'),
                adoptElement('S0/0/1', {}, [], refAdd()),
                adoptElement('S0/0/2', {}, [], refSubtract()),
                adoptDynamicElement('S0/0/3', {}, [
                    hydrateConditional(
                        (vs) => vs.counter?.isPositive === IsPositive.positive,
                        () => adoptElement('S0/0/3/0', {}, []),
                        create_S0_0_3_0,
                        'S0/0/3/0',
                    ),
                    hydrateConditional(
                        (vs) => vs.counter?.isPositive === IsPositive.negative,
                        () => adoptElement('S0/0/3/1', {}, []),
                        create_S0_0_3_1,
                        'S0/0/3/1',
                    ),
                ]),
            ]),
        ) as PageUsingCounterElement;
    return [refManager.getPublicAPI() as PageUsingCounterElementRefs, render];
}
