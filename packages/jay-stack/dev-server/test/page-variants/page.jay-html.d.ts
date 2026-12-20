import {
    JayElement,
    RenderElement,
    HTMLElementProxy,
    RenderElementOptions,
    JayContract,
} from '@jay-framework/runtime';

export interface PageViewState {
    title: string;
    queryKeys: string;
    count: number;
}

export interface PageElementRefs {
    increment: HTMLElementProxy<PageViewState, HTMLButtonElement>;
}

export type PageSlowViewState = Pick<PageViewState, 'title'>;

export type PageFastViewState = Pick<PageViewState, 'queryKeys' | 'count'>;

export type PageInteractiveViewState = Pick<PageViewState, 'count'>;

export type PageElement = JayElement<PageViewState, PageElementRefs>;
export type PageElementRender = RenderElement<PageViewState, PageElementRefs, PageElement>;
export type PageElementPreRender = [PageElementRefs, PageElementRender];
export type PageContract = JayContract<
    PageViewState,
    PageElementRefs,
    PageSlowViewState,
    PageFastViewState,
    PageInteractiveViewState
>;

export declare function render(options?: RenderElementOptions): PageElementPreRender;
