import {
    escapeHtml,
    htmlOf,
    type HtmlContent,
    type ServerRenderContext,
} from '@jay-framework/ssr-runtime';

export interface HtmlContentBindingViewState {
    title: string;
    richContent: HtmlContent;
}

export function renderToStream(vs: HtmlContentBindingViewState, ctx: ServerRenderContext): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<h1');
    w(' jay-coordinate="S0/0/0">');
    w(escapeHtml(String(vs.title)));
    w('</h1>');
    w('<div');
    w(' class="content"');
    w(' jay-coordinate="S0/0/1">');
    w(htmlOf(vs.richContent));
    w('</div>');
    w('</div>');
}

export function toClientViewState(vs: any): any {
    if (vs == null || typeof vs !== 'object') return vs;
    const out: any = project0(vs);
    return out;
}

function project0(v: any): any {
    if (v == null || typeof v !== 'object') return v;
    const out = { ...v };
    if ('richContent' in v) out['richContent'] = htmlOf(v['richContent']);
    return out;
}
