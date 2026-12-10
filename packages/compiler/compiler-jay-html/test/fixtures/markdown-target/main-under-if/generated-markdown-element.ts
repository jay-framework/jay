import { type MarkdownBuilder } from '@jay-framework/ssr-runtime';

export async function renderMarkdown(vs: any, md: MarkdownBuilder): Promise<void> {
    if (vs.ready) {
        md.open('main');
        md.open('h1');
        md.text(vs.title);
        md.close();
        md.close();
    }
}
