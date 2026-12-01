import {
    JayElement,
    element as e,
    dynamicText as dt,
    dynamicAttribute as da,
    dynamicProperty as dp,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    HTMLElementProxy,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    hydrateForEach,
    adoptDynamicElement,
} from '@jay-framework/runtime';

export interface ItemOfStringLiteralEscapingViewState {
    id: string;
    name: string;
}

export interface StringLiteralEscapingViewState {
    title: string;
    items: Array<ItemOfStringLiteralEscapingViewState>;
}

export interface StringLiteralEscapingElementRefs {
    nameInput: HTMLElementProxy<StringLiteralEscapingViewState, HTMLInputElement>;
}

export type StringLiteralEscapingSlowViewState = {};
export type StringLiteralEscapingFastViewState = StringLiteralEscapingViewState;
export type StringLiteralEscapingInteractiveViewState = StringLiteralEscapingViewState;

export type StringLiteralEscapingElement = JayElement<
    StringLiteralEscapingViewState,
    StringLiteralEscapingElementRefs
>;
export type StringLiteralEscapingElementRender = RenderElement<
    StringLiteralEscapingViewState,
    StringLiteralEscapingElementRefs,
    StringLiteralEscapingElement
>;
export type StringLiteralEscapingElementPreRender = [
    StringLiteralEscapingElementRefs,
    StringLiteralEscapingElementRender,
];
export type StringLiteralEscapingContract = JayContract<
    StringLiteralEscapingViewState,
    StringLiteralEscapingElementRefs,
    StringLiteralEscapingSlowViewState,
    StringLiteralEscapingFastViewState,
    StringLiteralEscapingInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): StringLiteralEscapingElementPreRender {
    const [itemsRefManager, []] = ReferencesManager.for(options, [], [], [], []);
    const [refManager, [refNameInput]] = ReferencesManager.for(options, ['nameInput'], [], [], [], {
        items: itemsRefManager,
    });
    const render = (viewState: StringLiteralEscapingViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptText('S0/0/0', (vs) => vs.title),
                adoptText('S0/0/3', (vs) => vs.title),
                adoptElement('S0/0/4', {}, [], refNameInput()),
                adoptElement('S0/0/5', { 'data-label': da((vs) => `${vs.title}\'s \\ label`) }, []),
                adoptElement('S0/0/6', { 'data-label': da((vs) => `${vs.title}\`s label`) }, []),
                adoptElement('S0/0/9', { value: dp((vs) => `${vs.title}\'s \\ v`) }, []),
                adoptText('S0/0/10', (vs) => `${vs.title}\'s \\ \`x`),
                adoptDynamicElement('S0/0/15', {}, [
                    hydrateForEach(
                        (vs: StringLiteralEscapingViewState) => vs.items,
                        'id',
                        'S0/0/15/0',
                        (vs1: ItemOfStringLiteralEscapingViewState) => [
                            adoptText('S1/1', (vs1) => vs1.name),
                        ],
                        (vs1: ItemOfStringLiteralEscapingViewState) => {
                            return e('li', { 'data-label': "item's \\ label" }, [
                                e('span', {}, ["the item's \\ name"]),
                                e('span', {}, [dt((vs1) => vs1.name)]),
                            ]);
                        },
                    ),
                ]),
            ]),
        ) as StringLiteralEscapingElement;
    return [refManager.getPublicAPI() as StringLiteralEscapingElementRefs, render];
}
