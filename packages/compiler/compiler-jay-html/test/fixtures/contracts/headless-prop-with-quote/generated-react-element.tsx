import { MapEventEmitterViewState } from '@jay-framework/runtime';
import { ReactElement } from 'react';
import {
    Jay4ReactElementProps,
    eventsFor,
    jay2React,
    mimicJayElement,
} from '@jay-framework/4-react';
import { CardViewState, CardRefs } from '../page-with-coded-region/card/card.jay-contract';
import { card } from '../page-with-coded-region/card/card';

export interface HeadlessPropWithQuoteViewState {
    pageTitle: string;
}

export type cardRef<ParentVS> = MapEventEmitterViewState<ParentVS, any>;
export interface HeadlessPropWithQuoteElementRefs {
    productCard: cardRef<HeadlessPropWithQuoteViewState>;
}

export interface HeadlessPropWithQuoteElementProps extends Jay4ReactElementProps<HeadlessPropWithQuoteViewState> {}

// @ts-expect-error headless components are not typed for the React target (pre-existing)
const Reactcard = jay2React(() => card);

export function reactRender({
    vs,
    context,
}: HeadlessPropWithQuoteElementProps): ReactElement<HeadlessPropWithQuoteElementProps, any> {
    return (
        <div>
            <h1>{vs.pageTitle}</h1>
            <Reactcard heading={"the product's \\ path"} {...eventsFor(context, 'productCard')} />
        </div>
    );
}

export const render = mimicJayElement(reactRender);
