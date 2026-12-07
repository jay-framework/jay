import { type MarkdownBuilder } from '@jay-framework/ssr-runtime';

export async function renderMarkdown(vs: any, md: MarkdownBuilder): Promise<void> {
    md.open('main');
    md.open('h1');
    md.text(vs.title);
    md.close();
    md.open('p');
    md.text('Welcome to the page.');
    md.close();
    md.close();
}
