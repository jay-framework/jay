import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface LiteralBracesViewState {
    name: string;
}

export function renderToStream(vs: LiteralBracesViewState, ctx: ServerRenderContext): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<p');
    w(' class="static"');
    w('>');
    w('a &#123; b &#125; c');
    w('</p>');
    w('<p');
    w(' class="inline-code"');
    w('>');
    w('use ');
    w('<code');
    w('>');
    w('&#123;title&#125;');
    w('</code>');
    w(' to bind');
    w('</p>');
    w('<p');
    w(' class="named"');
    w(' jay-coordinate="S0/0/2">');
    w(escapeHtml(String(`\u007Bx\u007D and ${vs.name}`)));
    w('</p>');
    w('<p');
    w(' class="dollar"');
    w(' jay-coordinate="S0/0/3">');
    w(escapeHtml(String(`$\u007Bx\u007D ${vs.name}`)));
    w('</p>');
    w('</div>');
}
