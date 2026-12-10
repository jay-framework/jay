import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface PreformattedViewState {
    sample: string;
    name: string;
    count: number;
}

export function renderToStream(vs: PreformattedViewState, ctx: ServerRenderContext): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<pre');
    w(' class="static"');
    w('>\n');
    w('<code');
    w(' class="language-ts"');
    w('>');
    w(
        'export interface Item &#123;\n \x20\x20\x20name: string;\n\n \x20\x20\x20count: number;\n&#125;',
    );
    w('</code>');
    w('</pre>');
    w('<pre');
    w(' class="leading-newline"');
    w('>\n');
    w('first line\n \x20\x20\x20indented');
    w('</pre>');
    w('<pre');
    w(' class="sole-binding"');
    w('>\n');
    w(escapeHtml(String(vs.sample)));
    w('</pre>');
    w('<pre');
    w(' class="mixed"');
    w(' jay-coordinate="S0/0/3">\n');
    w(escapeHtml(String(`name: ${vs.name}\n \x20\x20\x20count: \x20${vs.count}`)));
    w('</pre>');
    w('<pre');
    w(' class="elements"');
    w('>\n');
    w('<span');
    w('>');
    w('a');
    w('</span>');
    w(' ');
    w('<span');
    w('>');
    w('b');
    w('</span>');
    w('\n');
    w('<b');
    w(' jay-coordinate="S0/0/4/2">');
    w(escapeHtml(String(vs.name)));
    w('</b>');
    w('</pre>');
    w('</div>');
}
