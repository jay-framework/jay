import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface JayMarkdownStrippedViewState {
    title: string;
}

export function renderToStream(vs: JayMarkdownStrippedViewState, ctx: ServerRenderContext): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<main');
    w('>');
    w('<h1');
    w(' jay-coordinate="S0/0/0/0">');
    w(escapeHtml(String(vs.title)));
    w('</h1>');
    w('</main>');
    w('<aside');
    w('>');
    w('Author bio');
    w('</aside>');
    w('<aside');
    w('>');
    w('Ad');
    w('</aside>');
    w('</div>');
}
