import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

import { ProductCardViewState } from '../product-card/product-card.jay-contract';

export interface HeadlessInstanceLooseTextViewState {
    pageTitle: string;
}

export function renderToStream(
    vs: HeadlessInstanceLooseTextViewState,
    ctx: ServerRenderContext,
): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<h1');
    w(' jay-coordinate="S0/0/0">');
    w(escapeHtml(String(vs.pageTitle)));
    w('</h1>');
    const vs_product_card0 = (vs as any).__headlessInstances?.['S0/0/product-card:AR0'] as
        ProductCardViewState | undefined;
    if (vs_product_card0) {
        w('<div');
        w(' style="display: contents"');
        w(' jay-coordinate="S1/0">');
        w('<!--jc:S1/0/t0-->');
        w(escapeHtml(String(` Price: ${vs_product_card0.price} `)));
        w('<button');
        w(' jay-coordinate="S1/0/0">');
        w('Add to Cart');
        w('</button>');
        w('</div>');
    }
    w('</div>');
}
