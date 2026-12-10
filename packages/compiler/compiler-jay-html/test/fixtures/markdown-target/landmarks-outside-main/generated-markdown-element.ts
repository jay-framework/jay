import { type MarkdownBuilder } from '@jay-framework/ssr-runtime';

export async function renderMarkdown(vs: any, md: MarkdownBuilder): Promise<void> {
    md.open('main');
    md.open('h1');
    md.text(vs.title);
    md.close();
    md.close();
    md.open('article');
    md.open('h2');
    md.text('Related article');
    md.close();
    md.open('p');
    md.text('Self-contained.');
    md.close();
    md.close();
    md.open('aside');
    md.open('p');
    md.text('About the author.');
    md.close();
    md.close();
    md.open('aside');
    md.open('p');
    md.text('Unmarked aside.');
    md.close();
    md.close();
    md.open('address');
    md.text('Contact: hello@example.com');
    md.close();
}
