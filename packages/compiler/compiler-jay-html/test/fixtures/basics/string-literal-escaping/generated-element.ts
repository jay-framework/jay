import {
    JayElement,
    element as e,
    dynamicText as dt,
    dynamicAttribute as da,
    dynamicProperty as dp,
    RenderElement,
    ReferencesManager,
    dynamicElement as de,
    forEach,
    ConstructContext,
    HTMLElementProxy,
    RenderElementOptions,
    JayContract,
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

export function render(options?: RenderElementOptions): StringLiteralEscapingElementPreRender {
    const [itemsRefManager, []] = ReferencesManager.for(options, [], [], [], []);
    const [refManager, [refNameInput]] = ReferencesManager.for(options, ['nameInput'], [], [], [], {
        items: itemsRefManager,
    });
    const render = (viewState: StringLiteralEscapingViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', {}, [
                e('p', {}, [dt((vs) => vs.title)]),
                e('span', {}, ['the product\'s \\ "name"']),
                e('img', { src: '/a.jpg', alt: 'the product\'s \\ "image"' }, []),
                e(
                    'div',
                    {
                        'data-label': "product's \\ path",
                        style: { cssText: "font: 12px 'Open Sans';" },
                    },
                    [dt((vs) => vs.title)],
                ),
                e('input', { value: "it's \\ value" }, [], refNameInput()),
                e('div', { 'data-label': da((vs) => `${vs.title}\'s \\ label`) }, []),
                e('div', { 'data-label': da((vs) => `${vs.title}\`s label`) }, []),
                e('div', { 'data-path': 'C:\\dir', 'data-quote': 'say "hi"' }, []),
                e('span', {}, ['use <b> for bold & more']),
                e('input', { value: dp((vs) => `${vs.title}\'s \\ v`) }, []),
                e('span', {}, [dt((vs) => `${vs.title}\'s \\ \`x`)]),
                e('div', { 'data-amp': 'a &amp; b' }, []),
                e('p', { style: { cssText: 'font: 12px "Open Sans"; quotes: "\\201C"' } }, [
                    'quoted style',
                ]),
                e('span', {}, ['first line second line']),
                e('div', { title: 'first line second line' }, []),
                de('ul', {}, [
                    forEach(
                        (vs: StringLiteralEscapingViewState) => vs.items,
                        (vs1: ItemOfStringLiteralEscapingViewState) => {
                            return e('li', { 'data-label': "item's \\ label" }, [
                                e('span', {}, ["the item's \\ name"]),
                                e('span', {}, [dt((vs1) => vs1.name)]),
                            ]);
                        },
                        'id',
                    ),
                ]),
            ]),
        ) as StringLiteralEscapingElement;
    return [refManager.getPublicAPI() as StringLiteralEscapingElementRefs, render];
}
