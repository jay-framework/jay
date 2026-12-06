import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface TagOfForeachParentCollectionViewState {
    label: string;
}

export interface ItemOfForeachParentCollectionViewState {
    name: string;
    id: string;
}

export interface ForeachParentCollectionViewState {
    showTags: boolean;
    tags: Array<TagOfForeachParentCollectionViewState>;
    items: Array<ItemOfForeachParentCollectionViewState>;
}

export function renderToStream(
    vs: ForeachParentCollectionViewState,
    ctx: ServerRenderContext,
): void {
    const { write: w } = ctx;
    w('<ul');
    w(' jay-coordinate="S0/0">');
    for (const vs1 of vs.items) {
        w('<li');
        w(' jay-coordinate="S0/0/0">');
        w('<span');
        w(' class="name"');
        w(' jay-coordinate="S1/0">');
        w(escapeHtml(String(vs1.name)));
        w('</span>');
        if (vs.showTags) {
            w('<div');
            w(' jay-coordinate="S1/1">');
            for (const vs2 of vs.tags) {
                w('<span');
                w(' jay-coordinate="S1/1/0">');
                w('<i');
                w(' jay-coordinate="S2/0">');
                w(escapeHtml(String(`${vs2.label} of ${vs1.name}`)));
                w('</i>');
                w('</span>');
            }
            if (vs.tags.length === 0) {
                w('<!--jc:S1/1/0-->');
            }
            w('</div>');
        } else {
            w('<!--jc:S1/1-->');
        }
        w('</li>');
    }
    if (vs.items.length === 0) {
        w('<!--jc:S0/0/0-->');
    }
    w('</ul>');
}
