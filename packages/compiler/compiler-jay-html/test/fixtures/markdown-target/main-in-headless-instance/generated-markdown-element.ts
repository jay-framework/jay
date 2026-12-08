import { markdownOf, type MarkdownBuilder } from '@jay-framework/ssr-runtime';

export async function renderMarkdown(vs: any, md: MarkdownBuilder): Promise<void> {
    const vs_rich_card0 = (vs as any).__headlessInstances?.['S0/0/rich-card:AR0'] as any;
    if (vs_rich_card0) {
        md.open('main');
        md.open('h1');
        md.text(vs_rich_card0.title);
        md.close();
        md.open('div');
        md.raw(markdownOf(vs_rich_card0.body));
        md.close();
        md.close();
    }
}
