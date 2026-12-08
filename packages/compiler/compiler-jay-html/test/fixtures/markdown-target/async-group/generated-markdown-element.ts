import { type MarkdownBuilder } from '@jay-framework/ssr-runtime';

export async function renderMarkdown(vs: any, md: MarkdownBuilder): Promise<void> {
    md.open('main');
    md.open('h1');
    md.text(vs.title);
    md.close();
    {
        let ok0 = true;
        let value0: any;
        try {
            value0 = await vs.reviews;
        } catch (e) {
            ok0 = false;
            value0 = e;
        }
        if (ok0) {
            const vs1 = value0;
            md.open('ul');
            for (const vs2 of vs1) {
                md.open('li');
                md.text(vs2.text);
                md.close();
            }
            md.close();
        } else {
            const vs1 = value0;
            md.open('p');
            md.text(`Could not load reviews: ${vs1.message}`);
            md.close();
        }
    }
    {
        let ok1 = true;
        let value1: any;
        try {
            value1 = await vs.stock;
        } catch (e) {
            ok1 = false;
            value1 = e;
        }
        if (ok1) {
            const vs1 = value1;
            md.open('p');
            md.text(`In stock: ${vs1}`);
            md.close();
        } else {
            const vs1 = value1;
            md.open('p');
            md.text(`Stock unavailable: ${vs1.message}`);
            md.close();
        }
    }
    md.close();
}
