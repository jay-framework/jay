import { HTMLElementCollectionProxy, HTMLElementProxy, JayContract } from '@jay-framework/runtime';

export interface GalleryViewState {
    galleryTitle: string;
    selectedIndex: number;
}

export type GallerySlowViewState = Pick<GalleryViewState, 'galleryTitle'>;

export type GalleryFastViewState = Pick<GalleryViewState, 'selectedIndex'>;

export type GalleryInteractiveViewState = Pick<GalleryViewState, 'selectedIndex'>;

export interface GalleryRefs {
    next: HTMLElementProxy<GalleryViewState, HTMLButtonElement>;
}

export interface GalleryRepeatedRefs {
    next: HTMLElementCollectionProxy<GalleryViewState, HTMLButtonElement>;
}

export type GalleryContract = JayContract<
    GalleryViewState,
    GalleryRefs,
    GallerySlowViewState,
    GalleryFastViewState,
    GalleryInteractiveViewState
>;
