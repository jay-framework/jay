import { escapeHtml, escapeAttr, type ServerRenderContext } from '@jay-framework/ssr-runtime';

import { GalleryViewState } from './gallery/gallery.jay-contract';

export interface ImageOfPageWithRegionParentBindingViewState {
    _id: string;
    url: string;
}

export interface VariantOfPageWithRegionParentBindingViewState {
    id: string;
    variantName: string;
}

export interface PageWithRegionParentBindingViewState {
    productName: string;
    stockLabel: string;
    onSale: boolean;
    images: Array<ImageOfPageWithRegionParentBindingViewState>;
    variants: Array<VariantOfPageWithRegionParentBindingViewState>;
}

export function renderToStream(
    vs: PageWithRegionParentBindingViewState,
    ctx: ServerRenderContext,
): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<h1');
    w(' jay-coordinate="S0/0/0">');
    w(escapeHtml(String(vs.productName)));
    w('</h1>');
    const vs_gallery0 = (vs as any).__headlessInstances?.['S0/0/gallery:gallery'] as
        GalleryViewState | undefined;
    if (vs_gallery0) {
        w('<div');
        w(' class="gallery"');
        w(' style="display: contents"');
        w(' jay-coordinate="S1/0">');
        w('<div');
        w(' class="gallery"');
        w(' data-product="' + escapeAttr(String(vs.productName)) + '"');
        w(' jay-coordinate="S1/0/0">');
        w('<h2');
        w(' jay-coordinate="S1/0/0/0">');
        w(escapeHtml(String(`${vs_gallery0.galleryTitle} of ${vs.productName}`)));
        w('</h2>');
        w('<span');
        w(' class="stock"');
        w(' jay-coordinate="S1/0/0/1">');
        w(escapeHtml(String(vs.stockLabel)));
        w('</span>');
        if (vs.onSale) {
            w('<span');
            w(' class="sale"');
            w(' jay-coordinate="S1/0/0/2">');
            w('On sale');
            w('</span>');
        } else {
            w('<!--jc:S1/0/0/2-->');
        }
        for (const vs1 of vs.images) {
            w('<img');
            w(' src="' + escapeAttr(String(vs1.url)) + '"');
            w(' jay-coordinate="S1/0/0/3">');
            w('</img>');
        }
        if (vs.images.length === 0) {
            w('<!--jc:S1/0/0/3-->');
        }
        w('<button');
        w(' jay-coordinate="S1/0/0/4">');
        w('Next');
        w('</button>');
        w('</div>');
        w('</div>');
    }
    for (const vs1 of vs.variants) {
        w('<section');
        w(' jay-coordinate="S0/0/1">');
        const vs_gallery1 = (vs as any).__headlessInstances?.[String(vs1.id) + ',gallery:AR0'] as
            GalleryViewState | undefined;
        if (vs_gallery1) {
            w('<h3');
            w(' jay-coordinate="S4/0">');
            w(escapeHtml(String(`${vs_gallery1.galleryTitle} for ${vs1.variantName}`)));
            w('</h3>');
        }
        w('</section>');
    }
    if (vs.variants.length === 0) {
        w('<!--jc:S0/0/1-->');
    }
    w('</div>');
}
