import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface TagOfTextBesideConditionalViewState {
    label: string;
}

export interface TextBesideConditionalViewState {
    flag: boolean;
    title: string;
    tags: Array<TagOfTextBesideConditionalViewState>;
}

export function renderToStream(vs: TextBesideConditionalViewState, ctx: ServerRenderContext): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<section');
    w(' jay-coordinate="S0/0/0">');
    w('<span');
    w(' jay-coordinate="S0/0/0/0">');
    w(escapeHtml(String(vs.title)));
    w('</span>');
    w('<!--jc:S0/0/0/t0-->');
    w(escapeHtml(String(` plain ${vs.title} `)));
    if (vs.flag) {
        w('<i');
        w(' jay-coordinate="S0/0/0/1">');
        w('!');
        w('</i>');
    } else {
        w('<!--jc:S0/0/0/1-->');
    }
    w(' static tail');
    w('</section>');
    for (const vs1 of vs.tags) {
        w('<p');
        w(' jay-coordinate="S0/0/1">');
        w('<!--jc:S1/t0-->');
        w(escapeHtml(String(`${vs1.label} of ${vs.title} `)));
        if (vs.flag) {
            w('<i');
            w(' jay-coordinate="S1/0">');
            w('!');
            w('</i>');
        } else {
            w('<!--jc:S1/0-->');
        }
        w('</p>');
    }
    if (vs.tags.length === 0) {
        w('<!--jc:S0/0/1-->');
    }
    w('</div>');
}
