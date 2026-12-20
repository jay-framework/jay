import { HTMLElementCollectionProxy, HTMLElementProxy, JayContract } from '@jay-framework/runtime';

export interface PageViewState {
    title: string;
    queryKeys: string;
    count: number;
}

export type PageSlowViewState = Pick<PageViewState, 'title'>;

export type PageFastViewState = Pick<PageViewState, 'queryKeys' | 'count'>;

export type PageInteractiveViewState = Pick<PageViewState, 'count'>;

export interface PageRefs {
    increment: HTMLElementProxy<PageViewState, HTMLButtonElement>;
}

export interface PageRepeatedRefs {
    increment: HTMLElementCollectionProxy<PageViewState, HTMLButtonElement>;
}

export type PageContract = JayContract<
    PageViewState,
    PageRefs,
    PageSlowViewState,
    PageFastViewState,
    PageInteractiveViewState
>;
