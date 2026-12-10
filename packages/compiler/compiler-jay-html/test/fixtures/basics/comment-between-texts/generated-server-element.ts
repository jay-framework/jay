import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface CommentBetweenTextsViewState {
    flag: boolean;
    label: string;
    extra: string;
}

export function renderToStream(vs: CommentBetweenTextsViewState, ctx: ServerRenderContext): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<p');
    w(' jay-coordinate="S0/0/0">');
    w('<!--jc:S0/0/0/t0-->');
    w(escapeHtml(String(`head ${vs.label} `)));
    if (vs.flag) {
        w('<b');
        w(' jay-coordinate="S0/0/0/0">');
        w('B');
        w('</b>');
    } else {
        w('<!--jc:S0/0/0/0-->');
    }
    w('</p>');
    w('<p');
    w(' jay-coordinate="S0/0/1">');
    w('a b ');
    if (vs.flag) {
        w('<em');
        w(' jay-coordinate="S0/0/1/0">');
        w('B');
        w('</em>');
    } else {
        w('<!--jc:S0/0/1/0-->');
    }
    w(' z');
    w('</p>');
    w('<span');
    w(' jay-coordinate="S0/0/2">');
    w(escapeHtml(String(`${vs.label}${vs.extra}`)));
    w('</span>');
    w('</div>');
}
