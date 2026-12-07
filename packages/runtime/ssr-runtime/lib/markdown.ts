/**
 * Markdown rendering for the markdown server target (DL#257).
 *
 * A compiled markdown element (`renderMarkdown(vs, md)`) walks the page template the way the server
 * element does, and calls the builder below with the selected elements, text and `html-content`
 * values. The compiler decides *what* is emitted (landmark selection, dropped elements, `if` /
 * `forEach` / headless instances / async groups); this module decides *how* it is written as markdown.
 */

interface MdElement {
    kind: 'element';
    tag: string;
    attrs: Record<string, string>;
    children: MdNode[];
}
interface MdText {
    kind: 'text';
    text: string;
}
/** A pre-rendered markdown block (an `html-content` value's `markdownOf`). */
interface MdRaw {
    kind: 'raw';
    markdown: string;
}
type MdNode = MdElement | MdText | MdRaw;

/** Builder the compiled `renderMarkdown` writes to. */
export class MarkdownBuilder {
    private readonly root: MdElement = { kind: 'element', tag: '#root', attrs: {}, children: [] };
    private readonly stack: MdElement[] = [this.root];

    private get current(): MdElement {
        return this.stack[this.stack.length - 1];
    }

    /** Open an element; attributes are the few the markdown needs (`href`, `src`, `alt`, `class`). */
    open(tag: string, attrs: Record<string, unknown> = {}): void {
        const strAttrs: Record<string, string> = {};
        for (const [k, v] of Object.entries(attrs)) if (v != null) strAttrs[k] = String(v);
        const el: MdElement = {
            kind: 'element',
            tag: tag.toLowerCase(),
            attrs: strAttrs,
            children: [],
        };
        this.current.children.push(el);
        this.stack.push(el);
    }

    close(): void {
        if (this.stack.length > 1) this.stack.pop();
    }

    /** A text value (escaped where it would read as markdown syntax). */
    text(value: unknown): void {
        if (value == null) return;
        const text = String(value);
        if (text !== '') this.current.children.push({ kind: 'text', text });
    }

    /** A markdown block, emitted as is (`markdownOf(html-content)`). */
    raw(markdown: string): void {
        if (markdown && markdown.trim() !== '')
            this.current.children.push({ kind: 'raw', markdown });
    }

    toString(): string {
        return renderMarkdownTree(this.root);
    }
}

const HEADINGS: Record<string, number> = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
const INLINE_TAGS = new Set([
    'a',
    'abbr',
    'b',
    'bdi',
    'bdo',
    'br',
    'cite',
    'code',
    'data',
    'del',
    'dfn',
    'em',
    'i',
    'img',
    'ins',
    'kbd',
    'label',
    'mark',
    'q',
    's',
    'samp',
    'small',
    'span',
    'strike',
    'strong',
    'sub',
    'sup',
    'time',
    'u',
    'var',
    'wbr',
]);

function isBlock(node: MdNode): boolean {
    if (node.kind === 'raw') return true;
    if (node.kind === 'text') return false;
    return !INLINE_TAGS.has(node.tag);
}

/** Escape characters that would read as markdown inline syntax. */
function escapeInline(text: string): string {
    return text.replace(/([\\`*[\]<])/g, '\\$1');
}

/** Escape a paragraph start that would read as a heading, list, quote or rule. */
function escapeBlockStart(text: string): string {
    return text.replace(/^(#{1,6}\s|[-+>]\s|\d+[.)]\s|={3,}|-{3,})/, (m) => '\\' + m);
}

function codeSpan(text: string): string {
    const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length));
    const fence = '`'.repeat(longest + 1);
    const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
    return `${fence}${pad}${text}${pad}${fence}`;
}

function textContent(node: MdNode): string {
    if (node.kind === 'text') return node.text;
    if (node.kind === 'raw') return node.markdown;
    return node.children.map(textContent).join('');
}

/** Render children as inline markdown (whitespace collapsed, not trimmed). */
function inline(nodes: MdNode[]): string {
    return nodes.map(inlineNode).join('');
}

function inlineNode(node: MdNode): string {
    if (node.kind === 'text') return escapeInline(node.text.replace(/\s+/g, ' '));
    if (node.kind === 'raw') return node.markdown.trim().replace(/\s*\n\s*/g, ' ');
    const content = () => inline(node.children);
    switch (node.tag) {
        case 'strong':
        case 'b':
            return wrapInline('**', content());
        case 'em':
        case 'i':
            return wrapInline('*', content());
        case 'del':
        case 's':
        case 'strike':
            return wrapInline('~~', content());
        case 'code':
            return codeSpan(textContent(node).replace(/\s+/g, ' '));
        case 'br':
            return '\\\n';
        case 'img': {
            const src = node.attrs.src;
            if (!src) return '';
            return `![${escapeInline(node.attrs.alt ?? '')}](${linkDestination(src)})`;
        }
        case 'a': {
            const text = content().trim();
            const href = node.attrs.href;
            if (!href || href.startsWith('javascript:')) return content();
            if (!text) return `<${href}>`;
            return `[${text}](${linkDestination(href)})`;
        }
        default:
            // Inline wrappers pass through; a block element inside inline content flattens to text.
            return isBlock(node) ? ` ${content()} ` : content();
    }
}

function wrapInline(marker: string, text: string): string {
    const trimmed = text.trim();
    if (!trimmed) return text;
    const lead = text.startsWith(' ') ? ' ' : '';
    const trail = text.endsWith(' ') ? ' ' : '';
    return `${lead}${marker}${trimmed}${marker}${trail}`;
}

function linkDestination(url: string): string {
    return /[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, encodeURIComponent)}>` : url;
}

/** Normalize a run of inline markdown into a paragraph (trimmed, single spaces). */
function paragraph(text: string): string {
    return text
        .split('\\\n')
        .map((line) => line.replace(/ {2,}/g, ' ').trim())
        .join('\\\n')
        .trim();
}

/** Render children as a list of markdown blocks. */
function blocks(nodes: MdNode[]): string[] {
    const out: string[] = [];
    let pending: MdNode[] = [];
    const flush = () => {
        const p = paragraph(inline(pending));
        if (p) out.push(escapeBlockStart(p));
        pending = [];
    };
    for (const node of nodes) {
        if (isBlock(node)) {
            flush();
            out.push(...blockNode(node));
        } else pending.push(node);
    }
    flush();
    return out.filter((b) => b.trim() !== '');
}

function blockNode(node: MdNode): string[] {
    if (node.kind === 'raw') return [node.markdown.trim()];
    if (node.kind === 'text') return [paragraph(inlineNode(node))];
    const level = HEADINGS[node.tag];
    if (level) {
        const text = paragraph(inline(node.children)).replace(/\\\n/g, ' ');
        return text ? [`${'#'.repeat(level)} ${text}`] : [];
    }
    switch (node.tag) {
        case 'p': {
            const p = paragraph(inline(node.children));
            return p ? [escapeBlockStart(p)] : [];
        }
        case 'hr':
            return ['---'];
        case 'ul':
        case 'ol':
            return list(node);
        case 'pre':
            return [fencedCode(node)];
        case 'blockquote':
            return quote(blocks(node.children));
        case 'table':
            return table(node);
        default:
            // div, section, article, main, header, footer, nav, aside, figure, li outside a list, …
            return blocks(node.children);
    }
}

function list(node: MdElement): string[] {
    const ordered = node.tag === 'ol';
    const start = ordered && node.attrs.start ? parseInt(node.attrs.start, 10) || 1 : 1;
    const items = node.children.filter(
        (c): c is MdElement => c.kind === 'element' && c.tag === 'li',
    );
    const lines = items.map((item, i) => {
        const marker = ordered ? `${start + i}. ` : '- ';
        const indent = ' '.repeat(marker.length);
        const itemBlocks = blocks(item.children);
        if (itemBlocks.length === 0) return marker.trimEnd();
        return itemBlocks
            .map((b, bi) =>
                b
                    .split('\n')
                    .map((line, li) =>
                        bi === 0 && li === 0 ? marker + line : line === '' ? '' : indent + line,
                    )
                    .join('\n'),
            )
            .join('\n');
    });
    return lines.length > 0 ? [lines.join('\n')] : [];
}

function fencedCode(node: MdElement): string {
    const code = node.children.find(
        (c): c is MdElement => c.kind === 'element' && c.tag === 'code',
    );
    const classes = `${code?.attrs.class ?? ''} ${node.attrs.class ?? ''}`;
    const language = classes.match(/(?:^|\s)(?:language|lang)-([\w+#.-]+)/)?.[1] ?? '';
    const text = textContent(node).replace(/^\n/, '').replace(/\s+$/, '');
    const longest = Math.max(2, ...(text.match(/`{3,}/g) ?? []).map((r) => r.length));
    const fence = '`'.repeat(longest + 1);
    return `${fence}${language}\n${text}\n${fence}`;
}

function quote(inner: string[]): string[] {
    if (inner.length === 0) return [];
    return [
        inner
            .join('\n\n')
            .split('\n')
            .map((line) => (line === '' ? '>' : `> ${line}`))
            .join('\n'),
    ];
}

function table(node: MdElement): string[] {
    const rows: MdElement[] = [];
    const collect = (n: MdElement) => {
        for (const c of n.children) {
            if (c.kind !== 'element') continue;
            if (c.tag === 'tr') rows.push(c);
            else if (c.tag === 'thead' || c.tag === 'tbody' || c.tag === 'tfoot') collect(c);
        }
    };
    collect(node);
    const cells = rows.map((r) =>
        r.children
            .filter(
                (c): c is MdElement => c.kind === 'element' && (c.tag === 'td' || c.tag === 'th'),
            )
            .map((c) => paragraph(inline(c.children)).replace(/\\\n/g, ' ').replace(/\|/g, '\\|')),
    );
    if (cells.length === 0) return [];
    const width = Math.max(...cells.map((r) => r.length));
    if (width === 0) return [];
    const pad = (r: string[]) => [...r, ...Array(width - r.length).fill('')];
    const line = (r: string[]) => `| ${pad(r).join(' | ')} |`;
    const [header, ...body] = cells;
    return [[line(header), line(Array(width).fill('---')), ...body.map(line)].join('\n')];
}

/** Serialize a built tree to markdown: blocks separated by one blank line, ending in a newline. */
function renderMarkdownTree(root: MdElement): string {
    const out = blocks(root.children).join('\n\n');
    return out ? out + '\n' : '';
}

/** What a compiled markdown element exports (DL#257). */
export type RenderMarkdown = (vs: any, md: MarkdownBuilder) => Promise<void>;

/** Run a compiled `renderMarkdown` and return the markdown body. */
export async function renderMarkdownBody(render: RenderMarkdown, vs: object): Promise<string> {
    const md = new MarkdownBuilder();
    await render(vs, md);
    return md.toString();
}
