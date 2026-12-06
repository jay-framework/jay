import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface ProductOfTextBindingFormsViewState {
    name: string;
}

export interface TextBindingFormsViewState {
    title: string;
    flag: boolean;
    product: ProductOfTextBindingFormsViewState;
}

export function renderToStream(vs: TextBindingFormsViewState, ctx: ServerRenderContext): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<p');
    w(' jay-coordinate="S0/0/0">');
    w('<!--jc:S0/0/0/t0-->');
    w(escapeHtml(String(`${!vs.flag} `)));
    w('<b');
    w(' jay-coordinate="S0/0/0/0">');
    w('bang');
    w('</b>');
    w('<!--jc:S0/0/0/t1-->');
    w(escapeHtml(String(` ${!vs.flag}`)));
    w('</p>');
    w('<p');
    w(' jay-coordinate="S0/0/1">');
    w('<!--jc:S0/0/1/t0-->');
    w(escapeHtml(String(`${vs.product?.name} `)));
    w('<b');
    w(' jay-coordinate="S0/0/1/0">');
    w('spaced dot');
    w('</b>');
    w(escapeHtml(String(` ${vs.title}`)));
    w('</p>');
    w('</div>');
}
