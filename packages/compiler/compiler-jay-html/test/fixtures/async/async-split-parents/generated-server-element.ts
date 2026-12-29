import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface AsyncSplitParentsViewState {
    p1: Promise<string>;
}

export function renderToStream(vs: AsyncSplitParentsViewState, ctx: ServerRenderContext): void {
    const { write: w, onAsync } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<section');
    w(' jay-coordinate="S0/0/0">');
    w('<div jay-async="p1:pending">');
    w('<p');
    w(' jay-coordinate="S0/0/0/0">');
    w('Loading');
    w('</p>');
    w('</div>');
    onAsync(vs.p1, 'p1', {
        resolved: () => '<template></template>',
        rejected: () => '<template></template>',
    });
    w('</section>');
    w('<section');
    w(' jay-coordinate="S0/0/1">');
    w('<template jay-async="p1:pending"></template>');
    onAsync(vs.p1, 'p1', {
        resolved: (vs1) => '<p' + ' jay-coordinate="S0/0/1/0">' + escapeHtml(String(vs1)) + '</p>',
        rejected: () => '<template></template>',
    });
    w('</section>');
    w('</div>');
}
