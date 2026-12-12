import { JayContract } from '@jay-framework/runtime';

export interface ProductOfShelfViewState {
    _id: string;
    name: string;
}

export interface ShelfViewState {
    products: Array<ProductOfShelfViewState>;
}

export type ShelfSlowViewState = {};

export type ShelfFastViewState = {
    products: Array<ShelfViewState['products'][number]>;
};

export type ShelfInteractiveViewState = {
    products: Array<ShelfViewState['products'][number]>;
};

export interface ShelfRefs {}

export interface ShelfRepeatedRefs {}

export type ShelfContract = JayContract<
    ShelfViewState,
    ShelfRefs,
    ShelfSlowViewState,
    ShelfFastViewState,
    ShelfInteractiveViewState
>;
