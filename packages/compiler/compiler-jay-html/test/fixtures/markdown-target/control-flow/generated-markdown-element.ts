import { type MarkdownBuilder } from '@jay-framework/ssr-runtime';

export async function renderMarkdown(vs: any, md: MarkdownBuilder): Promise<void> {
    md.open('main');
    md.open('h1');
    md.text(vs.title);
    md.close();
    if (vs.showIntro) {
        md.open('p');
        md.text(vs.intro);
        md.close();
    }
    if (!vs.showIntro) {
        md.open('p');
        md.text('Hidden intro');
        md.close();
    }
    md.open('ul');
    for (const vs1 of vs.posts) {
        md.open('li');
        md.open('a', { href: vs1.url });
        md.text(vs1.title);
        md.close();
        md.text(' ');
        for (const vs2 of vs1.tags) {
            md.open('span');
            md.text(`#${vs2.name} `);
            md.close();
        }
        md.close();
    }
    md.close();
    md.close();
}
