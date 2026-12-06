import {
    JayElement,
    element as e,
    dynamicText as dt,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
} from '@jay-framework/runtime';

export interface ProductOfTextBindingFormsViewState {
    name: string;
}

export interface TextBindingFormsViewState {
    title: string;
    flag: boolean;
    product: ProductOfTextBindingFormsViewState;
}

export interface TextBindingFormsElementRefs {}

export type TextBindingFormsSlowViewState = Pick<TextBindingFormsViewState, 'title'>;

export type TextBindingFormsFastViewState = Pick<TextBindingFormsViewState, 'flag'> & {
    product: TextBindingFormsViewState['product'];
};

export type TextBindingFormsInteractiveViewState = Pick<TextBindingFormsViewState, 'flag'> & {
    product: TextBindingFormsViewState['product'];
};

export type TextBindingFormsElement = JayElement<
    TextBindingFormsViewState,
    TextBindingFormsElementRefs
>;
export type TextBindingFormsElementRender = RenderElement<
    TextBindingFormsViewState,
    TextBindingFormsElementRefs,
    TextBindingFormsElement
>;
export type TextBindingFormsElementPreRender = [
    TextBindingFormsElementRefs,
    TextBindingFormsElementRender,
];
export type TextBindingFormsContract = JayContract<
    TextBindingFormsViewState,
    TextBindingFormsElementRefs,
    TextBindingFormsSlowViewState,
    TextBindingFormsFastViewState,
    TextBindingFormsInteractiveViewState
>;

export function render(options?: RenderElementOptions): TextBindingFormsElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: TextBindingFormsViewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('div', {}, [
                e('p', {}, [
                    dt((vs) => `${!vs.flag} `),
                    e('b', {}, ['bang']),
                    dt((vs) => ` ${!vs.flag}`),
                ]),
                e('p', {}, [
                    dt((vs) => `${vs.product?.name} `),
                    e('b', {}, ['spaced dot']),
                    dt((vs) => ` ${vs.title}`),
                ]),
            ]),
        ) as TextBindingFormsElement;
    return [refManager.getPublicAPI() as TextBindingFormsElementRefs, render];
}
