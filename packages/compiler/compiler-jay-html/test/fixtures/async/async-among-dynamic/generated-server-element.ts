import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface AsyncAmongDynamicViewState {
    s1: string;
    flag: boolean;
    p1: Promise<string>;
}

export function renderToStream(vs: AsyncAmongDynamicViewState, ctx: ServerRenderContext): void {
    const { write: w, onAsync } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<div');
    w(' jay-coordinate="S0/0/0">');
    if (vs.flag) {
        w('<b');
        w(' jay-coordinate="S0/0/0/0">');
        w('F');
        w('</b>');
    } else {
        w('<!--jc:S0/0/0/0-->');
    }
    w('<div jay-async="p1:pending">');
    w('<span');
    w(' jay-coordinate="S0/0/0/1">');
    w('Loading');
    w('</span>');
    w('</div>');
    onAsync(vs.p1, 'p1', {
        resolved: (vs1) =>
            '<span' + ' jay-coordinate="S0/0/0/2">' + escapeHtml(String(vs1)) + '</span>',
        rejected: (vs1) =>
            '<span' +
            ' jay-coordinate="S0/0/0/3">' +
            escapeHtml(String(`err ${vs1.message}`)) +
            '</span>',
    });
    w('<!--jc:S0/0/0/t0-->');
    w(escapeHtml(String(` tail ${vs.s1} `)));
    w('</div>');
    w('</div>');
}
