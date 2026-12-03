import { escapeHtml, escapeAttr, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface TagOfForeachTextItemViewState {
    label: string;
    color: string;
}

export interface ForeachTextItemViewState {
    tags: Array<TagOfForeachTextItemViewState>;
}

export function renderToStream(vs: ForeachTextItemViewState, ctx: ServerRenderContext): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    for (const vs1 of vs.tags) {
        w('<span');
        w(' jay-coordinate="S0/0/0">');
        w(escapeHtml(String(vs1.label)));
        w('</span>');
    }
    for (const vs1 of vs.tags) {
        w('<b');
        w(' class="' + escapeAttr(String(vs1.color)) + '"');
        w(' jay-coordinate="S0/0/1">');
        w(escapeHtml(String(vs1.label)));
        w('</b>');
    }
    for (const vs1 of vs.tags) {
        w('<p');
        w(' jay-coordinate="S0/0/2">');
        w(escapeHtml(String(`${vs1.label} is `)));
        w('<i');
        w(' jay-coordinate="S3/0">');
        w(escapeHtml(String(vs1.color)));
        w('</i>');
        w('</p>');
    }
    w('</div>');
}
