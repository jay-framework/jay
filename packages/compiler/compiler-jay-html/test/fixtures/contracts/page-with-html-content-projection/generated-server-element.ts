import {
    escapeHtml,
    htmlOf,
    type HtmlContent,
    type ServerRenderContext,
} from '@jay-framework/ssr-runtime';

import { RichCardViewState } from '../rich-card/rich-card.jay-contract';

export interface NoteOfSectionOfPageWithHtmlContentProjectionViewState {
    id: string;
    text: HtmlContent;
}

export interface SectionOfPageWithHtmlContentProjectionViewState {
    id: string;
    body: HtmlContent;
    notes: Array<NoteOfSectionOfPageWithHtmlContentProjectionViewState>;
}

export interface PageWithHtmlContentProjectionViewState {
    intro: HtmlContent;
    sections: Array<SectionOfPageWithHtmlContentProjectionViewState>;
}

export function renderToStream(
    vs: PageWithHtmlContentProjectionViewState,
    ctx: ServerRenderContext,
): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<div');
    w(' class="intro"');
    w(' jay-coordinate="S0/0/0">');
    w(htmlOf(vs.intro));
    w('</div>');
    for (const vs1 of vs.sections) {
        w('<section');
        w(' jay-coordinate="S0/0/1">');
        w('<div');
        w(' class="body"');
        w(' jay-coordinate="S1/0">');
        w(htmlOf(vs1.body));
        w('</div>');
        w('<ul');
        w(' jay-coordinate="S1/1">');
        for (const vs2 of vs1.notes) {
            w('<li');
            w(' jay-coordinate="S1/1/0">');
            w(htmlOf(vs2.text));
            w('</li>');
        }
        if (vs1.notes.length === 0) {
            w('<!--jc:S1/1/0-->');
        }
        w('</ul>');
        const vs_rich_card0 = (vs as any).__headlessInstances?.[
            String(vs1.id) + ',rich-card:AR0'
        ] as RichCardViewState | undefined;
        if (vs_rich_card0) {
            w('<article');
            w(' jay-coordinate="S3/0">');
            w('<h2');
            w(' jay-coordinate="S3/0/0">');
            w(escapeHtml(String(vs_rich_card0.title)));
            w('</h2>');
            w('<div');
            w(' jay-coordinate="S3/0/1">');
            w(htmlOf(vs_rich_card0.body));
            w('</div>');
            w('</article>');
        }
        w('</section>');
    }
    if (vs.sections.length === 0) {
        w('<!--jc:S0/0/1-->');
    }
    const vs_rich_card1 = (vs as any).__headlessInstances?.['S0/0/rich-card:AR0'] as
        RichCardViewState | undefined;
    if (vs_rich_card1) {
        w('<aside');
        w(' jay-coordinate="S4/0">');
        w(htmlOf(vs_rich_card1.body));
        w('</aside>');
    }
    w('</div>');
}

export function toClientViewState(vs: any): any {
    if (vs == null || typeof vs !== 'object') return vs;
    const out: any = project0(vs);
    const instances = vs.__headlessInstances;
    if (instances && typeof instances === 'object') {
        const projected: any = {};
        for (const key of Object.keys(instances)) {
            const value = instances[key];
            if (key.endsWith(',rich-card:AR0')) projected[key] = project3(value);
            else if (key === 'S0/0/rich-card:AR0') projected[key] = project3(value);
            else projected[key] = value;
        }
        out.__headlessInstances = projected;
    }
    return out;
}

function project2(v: any): any {
    if (v == null || typeof v !== 'object') return v;
    const out = { ...v };
    if ('text' in v) out['text'] = htmlOf(v['text']);
    return out;
}

function project1(v: any): any {
    if (v == null || typeof v !== 'object') return v;
    const out = { ...v };
    if ('body' in v) out['body'] = htmlOf(v['body']);
    if ('notes' in v)
        out['notes'] = Array.isArray(v['notes'])
            ? v['notes'].map((item: any) => project2(item))
            : v['notes'];
    return out;
}

function project0(v: any): any {
    if (v == null || typeof v !== 'object') return v;
    const out = { ...v };
    if ('intro' in v) out['intro'] = htmlOf(v['intro']);
    if ('sections' in v)
        out['sections'] = Array.isArray(v['sections'])
            ? v['sections'].map((item: any) => project1(item))
            : v['sections'];
    return out;
}

function project3(v: any): any {
    if (v == null || typeof v !== 'object') return v;
    const out = { ...v };
    if ('body' in v) out['body'] = htmlOf(v['body']);
    return out;
}
