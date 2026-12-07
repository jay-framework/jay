import { type MarkdownBuilder } from '@jay-framework/ssr-runtime';

export async function renderMarkdown(vs: any, md: MarkdownBuilder): Promise<void> {
    md.open('main');
    md.open('header');
    md.open('h1');
    md.text(vs.title);
    md.close();
    md.close();
    md.open('nav');
    md.open('a', { href: '#intro' });
    md.text('Intro');
    md.close();
    md.close();
    md.open('p');
    md.text('Body text.');
    md.close();
    md.close();
}
