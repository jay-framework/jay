import { MapEventEmitterViewState } from '@jay-framework/runtime';
import { ReactElement } from 'react';
import {
    Jay4ReactElementProps,
    eventsFor,
    jay2React,
    mimicJayElement,
} from '@jay-framework/4-react';
import { Label } from './label';

export interface PropWithQuoteViewState {
    title: string;
}

export type LabelRef<ParentVS> = MapEventEmitterViewState<ParentVS, any>;
export interface PropWithQuoteElementRefs {
    productLabel: LabelRef<PropWithQuoteViewState>;
}

export interface PropWithQuoteElementProps extends Jay4ReactElementProps<PropWithQuoteViewState> {}

const ReactLabel = jay2React(() => Label);

export function reactRender({
    vs,
    context,
}: PropWithQuoteElementProps): ReactElement<PropWithQuoteElementProps, any> {
    return (
        <div>
            <ReactLabel text={"the product's \\ label"} {...eventsFor(context, 'productLabel')} />
        </div>
    );
}

export const render = mimicJayElement(reactRender);
