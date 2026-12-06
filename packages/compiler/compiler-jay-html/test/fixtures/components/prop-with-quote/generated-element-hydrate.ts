import {
    JayElement,
    RenderElement,
    ReferencesManager,
    ConstructContext,
    childComp,
    RenderElementOptions,
    MapEventEmitterViewState,
    JayContract,
    adoptElement,
} from '@jay-framework/runtime';
import { Label } from './label';

export interface PropWithQuoteViewState {
    title: string;
}

export type LabelRef<ParentVS> = MapEventEmitterViewState<ParentVS, ReturnType<typeof Label>>;
export interface PropWithQuoteElementRefs {
    productLabel: LabelRef<PropWithQuoteViewState>;
}

export type PropWithQuoteSlowViewState = {};
export type PropWithQuoteFastViewState = PropWithQuoteViewState;
export type PropWithQuoteInteractiveViewState = PropWithQuoteViewState;

export type PropWithQuoteElement = JayElement<PropWithQuoteViewState, PropWithQuoteElementRefs>;
export type PropWithQuoteElementRender = RenderElement<
    PropWithQuoteViewState,
    PropWithQuoteElementRefs,
    PropWithQuoteElement
>;
export type PropWithQuoteElementPreRender = [PropWithQuoteElementRefs, PropWithQuoteElementRender];
export type PropWithQuoteContract = JayContract<
    PropWithQuoteViewState,
    PropWithQuoteElementRefs,
    PropWithQuoteSlowViewState,
    PropWithQuoteFastViewState,
    PropWithQuoteInteractiveViewState
>;

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): PropWithQuoteElementPreRender {
    const [refManager, [refProductLabel]] = ReferencesManager.for(
        options,
        [],
        [],
        ['productLabel'],
        [],
    );
    const render = (viewState: PropWithQuoteViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('S0/0', {}, [
                childComp(
                    Label,
                    (vs: PropWithQuoteViewState) => ({ text: "the product's \\ label" }),
                    refProductLabel(),
                ),
            ]),
        ) as PropWithQuoteElement;
    return [refManager.getPublicAPI() as PropWithQuoteElementRefs, render];
}
