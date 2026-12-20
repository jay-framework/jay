import {
    JayElement,
    RenderElement,
    HTMLElementProxy,
    RenderElementOptions,
    JayContract,
} from '@jay-framework/runtime';

export interface PageBViewState {
    title: string;
    queryKeys: string;
    count: number;
}

export interface PageBElementRefs {
    increment: HTMLElementProxy<PageBViewState, HTMLButtonElement>;
}

export type PageSlowViewState = Pick<PageBViewState, 'title'>;

export type PageFastViewState = Pick<PageBViewState, 'queryKeys' | 'count'>;

export type PageInteractiveViewState = Pick<PageBViewState, 'count'>;

export type PageBElement = JayElement<PageBViewState, PageBElementRefs>;
export type PageBElementRender = RenderElement<PageBViewState, PageBElementRefs, PageBElement>;
export type PageBElementPreRender = [PageBElementRefs, PageBElementRender];
export type PageBContract = JayContract<
    PageBViewState,
    PageBElementRefs,
    PageBSlowViewState,
    PageBFastViewState,
    PageBInteractiveViewState
>;

export declare function render(options?: RenderElementOptions): PageBElementPreRender;
