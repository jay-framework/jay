import { escapeHtml, escapeAttr, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface ItemOfStringLiteralEscapingViewState {
    id: string;
    name: string;
}

export interface StringLiteralEscapingViewState {
    title: string;
    items: Array<ItemOfStringLiteralEscapingViewState>;
}

export function renderToStream(vs: StringLiteralEscapingViewState, ctx: ServerRenderContext): void {
    const { write: w } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<p');
    w(' jay-coordinate="S0/0/0">');
    w(escapeHtml(String(vs.title)));
    w('</p>');
    w('<span');
    w('>');
    w('the product\'s \\ "name"');
    w('</span>');
    w('<img');
    w(' src="/a.jpg"');
    w(' alt="the product\'s \\ &quot;image&quot;"');
    w(' />');
    w('<div');
    w(' data-label="product\'s \\ path"');
    w(' style="font: 12px \'Open Sans\';"');
    w(' jay-coordinate="S0/0/3">');
    w(escapeHtml(String(vs.title)));
    w('</div>');
    w('<input');
    w(' value="it\'s \\ value"');
    w(' jay-coordinate="S0/0/4" />');
    w('<div');
    w(' data-label="' + escapeAttr(String(`${vs.title}\'s \\ label`)) + '"');
    w(' jay-coordinate="S0/0/5">');
    w('</div>');
    w('<div');
    w(' data-label="' + escapeAttr(String(`${vs.title}\`s label`)) + '"');
    w(' jay-coordinate="S0/0/6">');
    w('</div>');
    w('<div');
    w(' data-path="C:\\dir"');
    w(' data-quote="say &quot;hi&quot;"');
    w('>');
    w('</div>');
    w('<span');
    w('>');
    w('use &lt;b&gt; for bold &amp; more');
    w('</span>');
    w('<input');
    w(' value="' + escapeAttr(String(`${vs.title}\'s \\ v`)) + '"');
    w(' jay-coordinate="S0/0/9" />');
    w('<span');
    w(' jay-coordinate="S0/0/10">');
    w(escapeHtml(String(`${vs.title}\'s \\ \`x`)));
    w('</span>');
    w('<div');
    w(' data-amp="a &amp;amp; b"');
    w('>');
    w('</div>');
    w('<p');
    w(' style="font: 12px &quot;Open Sans&quot;; quotes: &quot;\\201C&quot;"');
    w('>');
    w('quoted style');
    w('</p>');
    w('<span');
    w('>');
    w('first line second line');
    w('</span>');
    w('<div');
    w(' title="first line\n        second line"');
    w('>');
    w('</div>');
    w('<ul');
    w(' jay-coordinate="S0/0/15">');
    for (const vs1 of vs.items) {
        w('<li');
        w(' data-label="item\'s \\ label"');
        w(' jay-coordinate="S0/0/15/0">');
        w('<span');
        w(' jay-coordinate="S1/0">');
        w("the item's \\ name");
        w('</span>');
        w('<span');
        w(' jay-coordinate="S1/1">');
        w(escapeHtml(String(vs1.name)));
        w('</span>');
        w('</li>');
    }
    if (vs.items.length === 0) {
        w('<!--jc:S0/0/15/0-->');
    }
    w('</ul>');
    w('</div>');
}
