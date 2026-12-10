import { escapeAttr, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface ServerUnknownFieldBindingViewState {
    title: string;
}

export function renderToStream(
    vs: ServerUnknownFieldBindingViewState,
    ctx: ServerRenderContext,
): void {
    const { write: w } = ctx;
    w('<div');
    // @ts-expect-error -- `missing` is not in the ViewState; the server renders the unknown field as-is
    w(' data-x="' + escapeAttr(String(vs.missing)) + '"');
    w(' jay-coordinate="S0/0">');
    w('</div>');
}
