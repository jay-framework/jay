import {
    escapeHtml,
    htmlOf,
    type HtmlContent,
    type ServerRenderContext,
} from '@jay-framework/ssr-runtime';

export interface HtmlContentSlowBindingViewState {
    body: HtmlContent;
    count: number;
}

export function renderToStream(
    vs: HtmlContentSlowBindingViewState,
    ctx: ServerRenderContext,
): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<article');
    w('>');
    w(htmlOf(vs.body));
    w('</article>');
    w('<p');
    w(' jay-coordinate="S0/0/1">');
    w(escapeHtml(String(`Count: ${vs.count}`)));
    w('</p>');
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
    if ('body' in v) out['body'] = htmlOf(v['body']);
    return out;
}
