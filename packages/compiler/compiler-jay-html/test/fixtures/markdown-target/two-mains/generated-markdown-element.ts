import { type MarkdownBuilder } from '@jay-framework/ssr-runtime';

export async function renderMarkdown(vs: any, md: MarkdownBuilder): Promise<void> {
    if (vs.showFirst) {
        md.open('main');
        md.open('p');
        md.text('First main');
        md.close();
        md.close();
    }
    if (!vs.showFirst) {
        md.open('main');
        md.open('p');
        md.text('Second main');
        md.close();
        md.close();
    }
}
