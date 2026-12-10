import { markdownOf, type MarkdownBuilder } from '@jay-framework/ssr-runtime';

export async function renderMarkdown(vs: any, md: MarkdownBuilder): Promise<void> {
    md.open('main');
    md.open('h1');
    md.text(vs.title);
    md.close();
    md.open('div');
    md.raw(markdownOf(vs.doc));
    md.close();
    md.open('div');
    md.raw(markdownOf(vs.cms));
    md.close();
    md.close();
}
