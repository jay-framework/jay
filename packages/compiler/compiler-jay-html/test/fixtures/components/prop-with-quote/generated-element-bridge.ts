import {
    JayElement,
    RenderElement,
    MapEventEmitterViewState,
    JayContract,
} from '@jay-framework/runtime';
import {
    SecureReferencesManager,
    elementBridge,
    sandboxChildComp as childComp,
} from '@jay-framework/secure';
// @ts-expect-error Cannot find module
import { Label } from './label?jay-workerSandbox';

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

export function render(): PropWithQuoteElementPreRender {
    const [refManager, [refProductLabel]] = SecureReferencesManager.forElement(
        [],
        [],
        ['productLabel'],
        [],
    );
    const render = (viewState: PropWithQuoteViewState) =>
        elementBridge(viewState, refManager, () => [
            childComp(
                Label,
                (vs: PropWithQuoteViewState) => ({ text: "the product's \\ label" }),
                refProductLabel(),
            ),
        ]) as PropWithQuoteElement;
    return [refManager.getPublicAPI() as PropWithQuoteElementRefs, render];
}
