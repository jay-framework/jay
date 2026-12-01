import { escapeHtml, escapeAttr, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface StyleWithQuotedStaticPartViewState {
    title: string;
}

export function renderToStream(
    vs: StyleWithQuotedStaticPartViewState,
    ctx: ServerRenderContext,
): void {
    const { write: w } = ctx;
    w('<div');
    w(' style="' + escapeAttr(String(`font-family: \'Open Sans\'; color: ${vs.title}`)) + '"');
    w(' jay-coordinate="S0/0">');
    w(escapeHtml(String(vs.title)));
    w('</div>');
}
