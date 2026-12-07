import { type MarkdownBuilder } from '@jay-framework/ssr-runtime';

export async function renderMarkdown(vs: any, md: MarkdownBuilder): Promise<void> {
    md.open('div');
    md.open('header');
    md.open('a', { href: '/' });
    md.text('Site');
    md.close();
    md.close();
    md.open('h1');
    md.text(vs.title);
    md.close();
    md.open('footer');
    md.text('Footer');
    md.close();
    md.close();
}
