import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface AsyncRejectedOnlyViewState {
    p1: Promise<string>;
}

export function renderToStream(vs: AsyncRejectedOnlyViewState, ctx: ServerRenderContext): void {
    const { write: w, onAsync } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<template jay-async="p1:pending"></template>');
    onAsync(vs.p1, 'p1', {
        resolved: () => '<template></template>',
        rejected: (vs1) =>
            '<p' + ' jay-coordinate="S0/0/0">' + escapeHtml(String(`err ${vs1.message}`)) + '</p>',
    });
    w('</div>');
}
