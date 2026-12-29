import {
    BaseJayElement,
    JayElement,
    RenderElement,
    ReferencesManager,
    withData,
    ConstructContext,
    HTMLElementCollectionProxy,
    HTMLElementProxy,
    RenderElementOptions,
    JayContract,
    adoptElement,
    adoptDynamicElement,
} from '@jay-framework/runtime';

export interface TreeOfIndirectRecursion2ViewState {
    id: string;
    name: string;
    hasChildren: boolean;
    isOpen: boolean;
    children: Array<TreeOfIndirectRecursion2ViewState>;
}

export interface IndirectRecursion2ViewState {
    tree: Array<TreeOfIndirectRecursion2ViewState>;
}

export interface IndirectRecursion2ElementRefs {
    tree: {
        menuItemName: HTMLElementCollectionProxy<
            TreeOfIndirectRecursion2ViewState,
            HTMLSpanElement
        >;
        menuItem: HTMLElementProxy<Array<TreeOfIndirectRecursion2ViewState>, HTMLUListElement>;
    };
}

export type IndirectRecursion2SlowViewState = {};
export type IndirectRecursion2FastViewState = IndirectRecursion2ViewState;
export type IndirectRecursion2InteractiveViewState = IndirectRecursion2ViewState;

export type IndirectRecursion2Element = JayElement<
    IndirectRecursion2ViewState,
    IndirectRecursion2ElementRefs
>;
export type IndirectRecursion2ElementRender = RenderElement<
    IndirectRecursion2ViewState,
    IndirectRecursion2ElementRefs,
    IndirectRecursion2Element
>;
export type IndirectRecursion2ElementPreRender = [
    IndirectRecursion2ElementRefs,
    IndirectRecursion2ElementRender,
];
export type IndirectRecursion2Contract = JayContract<
    IndirectRecursion2ViewState,
    IndirectRecursion2ElementRefs,
    IndirectRecursion2SlowViewState,
    IndirectRecursion2FastViewState,
    IndirectRecursion2InteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): IndirectRecursion2ElementPreRender {
    const [refManager, [refMenuItem]] = ReferencesManager.for(options, ['menuItem'], [], [], []);
    const render = (viewState: IndirectRecursion2ViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [adoptDynamicElement('S0/0/0/0', {}, [], refMenuItem())]),
        ) as IndirectRecursion2Element;
    return [refManager.getPublicAPI() as IndirectRecursion2ElementRefs, render];
}
