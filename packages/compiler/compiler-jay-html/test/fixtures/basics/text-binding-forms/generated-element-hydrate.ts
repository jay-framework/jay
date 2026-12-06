import {
    JayElement,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    adoptDynamicElement,
    STATIC,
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

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): TextBindingFormsElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState: TextBindingFormsViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                adoptDynamicElement('S0/0/0', {}, [
                    adoptText((vs) => `${!vs.flag} `, 'S0/0/0/t0'),
                    adoptElement('S0/0/0/0', {}, []),
                    adoptText((vs) => ` ${!vs.flag}`, 'S0/0/0/t1'),
                ]),
                adoptDynamicElement('S0/0/1', {}, [
                    adoptText((vs) => `${vs.product?.name} `, 'S0/0/1/t0'),
                    adoptElement('S0/0/1/0', {}, []),
                    STATIC,
                ]),
            ]),
        ) as TextBindingFormsElement;
    return [refManager.getPublicAPI() as TextBindingFormsElementRefs, render];
}
