/**
 * Markdown server target (Design Log #257): the markdown twin of the server element.
 *
 * Emits a per-route module exporting `renderMarkdown(vs, md)`. It walks the jay-html tree with the
 * server target's semantics (lexical scopes, `if`, `forEach`, headless instances via
 * `vs.__headlessInstances`, async groups) and calls a {@link MarkdownBuilder} (ssr-runtime), which
 * writes the markdown. Only the page's content landmarks are emitted (DL#257 Q2):
 *
 * - `<main>`, `<article>`, `<aside>` (unless `jay-markdown="exclude"`) and any element marked
 *   `jay-markdown="include"` are selected, with their whole subtree;
 * - everything else outside them (site chrome: `header`, `nav`, `footer`, wrappers) is not emitted;
 * - a page without `<main>` is emitted whole;
 * - `jay-markdown="exclude"` drops a subtree anywhere.
 */

import {
    Import,
    Imports,
    JayErrorType,
    JayPromiseType,
    RenderFragment,
    WithValidations,
} from '@jay-framework/compiler-shared';
import { HTMLElement, NodeType } from 'node-html-parser';
import Node from 'node-html-parser/dist/nodes/node';
import {
    parseCondition,
    parseServerTargetCondition,
    parseServerTemplateExpression,
    ServerValidations,
    Variables,
} from '../expressions/expression-compiler';
import { JayHeadlessImports, JayHtmlSourceFile } from './jay-html-source-file';
import {
    AsyncDirectiveTypes,
    checkAsync,
    ensureSingleChildElement,
    getComponentName,
    isConditional,
    isForEach,
} from './jay-html-helpers';
import { Indent } from './indent';
import { assignCoordinates } from './assign-coordinates';
import {
    decodedGrammarInput,
    decodeHtmlEntities,
    escapeForGrammar,
    extractHeadlessCoordinate,
    filterContentNodes,
    findHtmlContentBindings,
    isIgnorableWhitespace,
    isPreformatted,
    isValidationError,
    parseTextBinding,
    restoreBraceSentinels,
    resolveHeadlessImport,
    validateAsyncAccessor,
    validateForEachAccessor,
} from './jay-html-compiler-shared';
import { buildStructuralCoercions } from './structural-coercions';

/** The one markdown attribute (DL#257 TL;DR 8). */
export const JAY_MARKDOWN_ATTR = 'jay-markdown';

/** Elements that carry no readable content: never emitted (DL#257 Q3). */
const DROPPED_TAGS = new Set([
    'script',
    'style',
    'svg',
    'form',
    'button',
    'input',
    'select',
    'textarea',
    'template',
    'noscript',
    'iframe',
    'canvas',
    'link',
    'meta',
]);

/** Attributes the markdown needs, per tag. Everything else is ignored. */
const KEPT_ATTRIBUTES: Record<string, string[]> = {
    a: ['href'],
    img: ['src', 'alt'],
    code: ['class'],
    pre: ['class'],
    ol: ['start'],
};

const LANDMARKS = new Set(['main', 'article', 'aside']);

/** Inline elements: whitespace between two of them separates words (mirrors the ssr-runtime list). */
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

function isInlineSibling(node: Node | undefined): boolean {
    if (!node) return false;
    if (node.nodeType === NodeType.TEXT_NODE) return (node.innerText || '').trim() !== '';
    if (node.nodeType !== NodeType.ELEMENT_NODE) return false;
    const el = node as HTMLElement;
    return INLINE_TAGS.has(tagOf(el)) || el.rawTagName.includes(':');
}

interface MarkdownContext {
    variables: Variables;
    indent: Indent;
    headlessContractNames: Set<string>;
    headlessImports: JayHeadlessImports[];
    headlessInstanceCounter: { count: number };
    asyncCounter: { count: number };
    varMappings: Record<string, string>;
    insideForEach: boolean;
    /** Inside a selected subtree (or the page has no `<main>`): elements and text are emitted. */
    selected: boolean;
    /** The page has a `<main>`: landmark selection is on. */
    selectionMode: boolean;
    /** Invalid-binding validations of the whole file, one per source location (DL#296). */
    validations: ServerValidations;
}

function line(indent: Indent, code: string, imports: Imports = Imports.none()): RenderFragment {
    return new RenderFragment(`${indent.firstLine}${code}`, imports);
}

function merge(fragments: RenderFragment[]): RenderFragment {
    return fragments
        .filter((f) => f.rendered.trim().length > 0 || f.validations.length > 0)
        .reduce((prev, curr) => RenderFragment.merge(prev, curr, '\n'), RenderFragment.empty());
}

function tagOf(element: HTMLElement): string {
    return (element.rawTagName || '').toLowerCase();
}

function markdownMark(element: HTMLElement): string | undefined {
    return element.getAttribute(JAY_MARKDOWN_ATTR) ?? undefined;
}

function isExcluded(element: HTMLElement): boolean {
    return markdownMark(element) === 'exclude' || DROPPED_TAGS.has(tagOf(element));
}

/** Is this element the root of a selected subtree (DL#257 Q2)? */
function isSelectedLandmark(element: HTMLElement): boolean {
    if (markdownMark(element) === 'include') return true;
    return LANDMARKS.has(tagOf(element));
}

/** Does the subtree hold an element that starts a selected subtree? */
function containsLandmark(element: HTMLElement): boolean {
    for (const child of element.childNodes) {
        if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
        const el = child as HTMLElement;
        if (isExcluded(el)) continue;
        if (isSelectedLandmark(el) || containsLandmark(el)) return true;
    }
    return false;
}

function hasMain(body: HTMLElement): boolean {
    const visit = (el: HTMLElement): boolean => {
        if (isExcluded(el)) return false;
        if (tagOf(el) === 'main') return true;
        return el.childNodes.some(
            (c) => c.nodeType === NodeType.ELEMENT_NODE && visit(c as HTMLElement),
        );
    };
    return visit(body);
}

function renderMarkdownNode(node: Node, context: MarkdownContext): RenderFragment {
    if (node.nodeType === NodeType.TEXT_NODE) {
        if (!context.selected || isIgnorableWhitespace(node)) return RenderFragment.empty();
        return renderMarkdownText(node, context);
    }
    if (node.nodeType === NodeType.ELEMENT_NODE) {
        return renderMarkdownElement(node as HTMLElement, context);
    }
    return RenderFragment.empty();
}

/**
 * Markdown is text, not HTML: static parts are decoded (DL#262: `&#123;` → `{`, protected from
 * the grammar like in the element target), and whitespace inside `<pre>` is kept.
 */
function renderMarkdownText(node: Node, context: MarkdownContext): RenderFragment {
    const text = node.innerText || '';
    const options = { preserveWhitespace: isPreformatted(node) };
    const [fragment, isDynamic] = parseServerTemplateExpression(
        decodedGrammarInput(text, options),
        context.variables,
        () => parseTextBinding(text, context.variables, options).validations,
        context.validations.at(node, 'text'),
    );
    if (isDynamic)
        return line(context.indent, `md.text(${restoreBraceSentinels(fragment).rendered});`);
    return line(context.indent, `md.text(${JSON.stringify(decodeHtmlEntities(text))});`);
}

function renderMarkdownElement(element: HTMLElement, context: MarkdownContext): RenderFragment {
    if (isExcluded(element)) return RenderFragment.empty();

    const componentMatch = getComponentName(
        element.rawTagName,
        new Set(),
        context.headlessContractNames,
    );
    if (componentMatch !== null && componentMatch.kind === 'headless-instance') {
        return renderMarkdownHeadlessInstance(element, context, componentMatch.name);
    }

    // The server target reports `if` + `forEach` on one element; nothing to emit here.
    if (isConditional(element) && isForEach(element)) return RenderFragment.empty();

    if (!context.selected && !isSelectedLandmark(element) && !containsLandmark(element))
        return RenderFragment.empty();

    const { variables, indent } = context;
    const inner = new Indent(indent.curr + '    ');

    if (isConditional(element)) {
        const condition = element.getAttribute('if');
        const renderedCondition = parseServerTargetCondition(
            condition,
            variables,
            () => parseCondition(condition, variables).validations,
            context.validations.at(element, 'if'),
        );
        const body = renderMarkdownElementContent(element, { ...context, indent: inner });
        if (!body.rendered.trim()) return RenderFragment.empty();
        return new RenderFragment(
            `${indent.firstLine}if (${renderedCondition.rendered}) {\n${body.rendered}\n${indent.firstLine}}`,
            body.imports,
            [...renderedCondition.validations, ...body.validations],
        );
    }

    if (isForEach(element)) {
        const forEach = element.getAttribute('forEach');
        const trackBy = element.getAttribute('trackBy');
        const validated = validateForEachAccessor(forEach, variables);
        if (isValidationError(validated)) return validated;
        const { accessor, childVariables } = validated;
        const arrayExpr = accessor.render().rendered;
        const itemContext: MarkdownContext = {
            ...context,
            variables: childVariables,
            indent: inner,
            varMappings: {
                ...context.varMappings,
                [trackBy]: `${childVariables.currentVar}.${trackBy}`,
            },
            insideForEach: true,
        };
        const body = renderMarkdownElementContent(element, itemContext);
        if (!body.rendered.trim()) return RenderFragment.empty();
        const safeArrayExpr = arrayExpr.includes('?.') ? `(${arrayExpr} ?? [])` : arrayExpr;
        return new RenderFragment(
            `${indent.firstLine}for (const ${childVariables.currentVar} of ${safeArrayExpr}) {\n${body.rendered}\n${indent.firstLine}}`,
            body.imports,
            body.validations,
        );
    }

    return renderMarkdownElementContent(element, context);
}

/** An element's own markdown: open/close when selected, children either way. */
function renderMarkdownElementContent(
    element: HTMLElement,
    context: MarkdownContext,
): RenderFragment {
    const selected = context.selected || isSelectedLandmark(element);
    const childContext: MarkdownContext = { ...context, selected };
    const tag = tagOf(element);
    const parts: RenderFragment[] = [];

    if (selected) parts.push(renderOpen(element, tag, context));

    const childNodes = filterContentNodes(element.childNodes, true);
    const htmlContent = selected ? findHtmlContentBindings(childNodes, context.variables) : [];
    if (htmlContent.length > 0) {
        // The other targets report a non-sole html-content child; emit it whole here.
        const text = childNodes.length === 1 ? childNodes[0].innerText || '' : '';
        const [fragment, isDynamic] = parseServerTemplateExpression(
            escapeForGrammar(text),
            context.variables,
            () => parseTextBinding(text, context.variables).validations,
            context.validations.at(childNodes.length === 1 ? childNodes[0] : element, 'text'),
        );
        if (isDynamic)
            parts.push(
                line(
                    context.indent,
                    `md.raw(markdownOf(${fragment.rendered}));`,
                    Imports.for(Import.markdownOfServer),
                ),
            );
    } else {
        // Unfiltered: whitespace between inline siblings separates words in markdown.
        parts.push(renderMarkdownChildren(element.childNodes, childContext));
    }

    if (selected) parts.push(line(context.indent, `md.close();`));
    return merge(parts);
}

function renderOpen(element: HTMLElement, tag: string, context: MarkdownContext): RenderFragment {
    const kept = KEPT_ATTRIBUTES[tag] ?? [];
    const attrs: string[] = [];
    const validations: string[] = [];
    for (const name of kept) {
        const value = element.getAttribute(name);
        if (value == null) continue;
        if (name === 'class' && value.includes('{')) continue; // only static classes (code language)
        const [fragment, isDynamic] = parseServerTemplateExpression(
            escapeForGrammar(value),
            context.variables,
            () => [],
            context.validations.at(element, name),
        );
        validations.push(...fragment.validations);
        attrs.push(
            `${name}: ${isDynamic ? fragment.rendered : JSON.stringify(decodeHtmlEntities(value))}`,
        );
    }
    const attrsCode = attrs.length > 0 ? `, { ${attrs.join(', ')} }` : '';
    return new RenderFragment(
        `${context.indent.firstLine}md.open(${JSON.stringify(tag)}${attrsCode});`,
        Imports.none(),
        validations,
    );
}

function renderMarkdownChildren(childNodes: Node[], context: MarkdownContext): RenderFragment {
    const parts: RenderFragment[] = [];
    const handledAsync = new Set<string>();
    const contentNodes = childNodes.filter((n) => n.nodeType !== NodeType.COMMENT_NODE);
    contentNodes.forEach((child, i) => {
        if (isIgnorableWhitespace(child)) {
            // Whitespace between two inline siblings separates words; elsewhere it adds nothing.
            if (
                context.selected &&
                isInlineSibling(contentNodes[i - 1]) &&
                isInlineSibling(contentNodes[i + 1])
            )
                parts.push(line(context.indent, `md.text(' ');`));
            return;
        }
        if (child.nodeType === NodeType.ELEMENT_NODE) {
            const asyncDir = checkAsync(child as HTMLElement);
            if (asyncDir.isAsync) {
                const propName = (child as HTMLElement).getAttribute(asyncDir.directive);
                if (handledAsync.has(propName)) return;
                handledAsync.add(propName);
                parts.push(renderMarkdownAsyncGroup(propName, childNodes, context));
                return;
            }
        }
        parts.push(renderMarkdownNode(child, context));
    });
    return merge(parts);
}

/**
 * Async group (DL#257 Q3): awaits the promise and renders the resolved (or rejected) branch. The
 * loading branch never appears in markdown — there are no swap scripts.
 */
function renderMarkdownAsyncGroup(
    propName: string,
    siblings: Node[],
    context: MarkdownContext,
): RenderFragment {
    const find = (type: typeof AsyncDirectiveTypes.resolved) =>
        siblings.find(
            (n) =>
                n.nodeType === NodeType.ELEMENT_NODE &&
                checkAsync(n as HTMLElement) === type &&
                (n as HTMLElement).getAttribute(type.directive) === propName,
        ) as HTMLElement | undefined;
    const resolvedEl = find(AsyncDirectiveTypes.resolved);
    const rejectedEl = find(AsyncDirectiveTypes.rejected);
    if (!resolvedEl && !rejectedEl) return RenderFragment.empty();

    const { variables, indent } = context;
    const asyncResult = validateAsyncAccessor(propName, 'when-resolved', variables);
    if (isValidationError(asyncResult)) return asyncResult;
    const asyncExpr = asyncResult.render().rendered;

    const id = context.asyncCounter.count++;
    const ok = `ok${id}`;
    const value = `value${id}`;
    const inner = new Indent(indent.curr + '    ');

    const branch = (el: HTMLElement | undefined, type: typeof JayErrorType | undefined) => {
        if (!el) return RenderFragment.empty();
        const branchVariables = new Variables(
            type ?? (asyncResult.resolvedType as JayPromiseType).itemType,
            variables,
            1,
            undefined,
            {},
            variables.lexicallyInScope,
        );
        const body = renderMarkdownElement(el, {
            ...context,
            variables: branchVariables,
            indent: new Indent(inner.curr + '    '),
        });
        if (!body.rendered.trim()) return body;
        return new RenderFragment(
            `${inner.firstLine}    const ${branchVariables.currentVar} = ${value};\n${body.rendered}`,
            body.imports,
            body.validations,
        );
    };
    const resolved = branch(resolvedEl, undefined);
    const rejected = branch(rejectedEl, JayErrorType);
    if (!resolved.rendered.trim() && !rejected.rendered.trim()) return RenderFragment.empty();

    const code = [
        `${indent.firstLine}{`,
        `${inner.firstLine}let ${ok} = true;`,
        `${inner.firstLine}let ${value}: any;`,
        `${inner.firstLine}try {`,
        `${inner.firstLine}    ${value} = await ${asyncExpr};`,
        `${inner.firstLine}} catch (e) {`,
        `${inner.firstLine}    ${ok} = false;`,
        `${inner.firstLine}    ${value} = e;`,
        `${inner.firstLine}}`,
        `${inner.firstLine}if (${ok}) {`,
        resolved.rendered,
        `${inner.firstLine}} else {`,
        rejected.rendered,
        `${inner.firstLine}}`,
        `${indent.firstLine}}`,
    ]
        .filter((l) => l.trim() !== '')
        .join('\n');
    return new RenderFragment(code, resolved.imports.plus(rejected.imports), [
        ...resolved.validations,
        ...rejected.validations,
    ]);
}

/**
 * A headless instance (`<jay:x>`): its inline template renders against the instance ViewState from
 * `vs.__headlessInstances[key]` — the same key computation as the server target.
 */
function renderMarkdownHeadlessInstance(
    element: HTMLElement,
    context: MarkdownContext,
    contractName: string,
): RenderFragment {
    const { indent } = context;
    const headlessResult = resolveHeadlessImport(contractName, context.headlessImports);
    if (isValidationError(headlessResult)) return headlessResult;
    const headlessImport = headlessResult;

    const idx = context.headlessInstanceCounter.count++;
    const varName = `vs_${contractName.replace(/-/g, '_')}${idx}`;

    const coordResult = extractHeadlessCoordinate(element, contractName);
    if (isValidationError(coordResult)) return coordResult;
    const { instanceCoord, coordinateSuffix } = coordResult;

    let instanceKeyExpr: string;
    if (context.insideForEach) {
        const trackByKeys = Object.keys(context.varMappings);
        const trackByExpr =
            trackByKeys.length > 0
                ? context.varMappings[trackByKeys[trackByKeys.length - 1]]
                : 'undefined';
        instanceKeyExpr = `String(${trackByExpr}) + ',${coordinateSuffix}'`;
    } else {
        instanceKeyExpr = `'${instanceCoord}'`;
    }

    if (!context.selected && !containsLandmark(element)) return RenderFragment.empty();

    const ifCondition = element.attributes.if;
    const guardIndent = ifCondition ? new Indent(indent.curr + '    ') : indent;
    const bodyIndent = new Indent(guardIndent.curr + '    ');
    const instanceContext: MarkdownContext = {
        ...context,
        variables: new Variables(
            headlessImport.rootType,
            context.variables,
            0,
            varName,
        ).asLexical(),
        indent: bodyIndent,
    };
    const children = renderMarkdownChildren(element.childNodes, instanceContext);
    if (!children.rendered.trim()) return children;

    const coercions = headlessImport.structural
        ? buildStructuralCoercions(`${varName}_raw`, headlessImport.contract?.tags ?? [])
        : [];
    const extraction =
        coercions.length > 0
            ? [
                  `${guardIndent.firstLine}const ${varName}_raw = (vs as any).__headlessInstances?.[${instanceKeyExpr}] as any;`,
                  `${guardIndent.firstLine}const ${varName} = ${varName}_raw ? ({ ...${varName}_raw, ${coercions.join(', ')} } as any) : undefined;`,
              ]
            : [
                  `${guardIndent.firstLine}const ${varName} = (vs as any).__headlessInstances?.[${instanceKeyExpr}] as any;`,
              ];
    const guarded = [
        ...extraction,
        `${guardIndent.firstLine}if (${varName}) {`,
        children.rendered,
        `${guardIndent.firstLine}}`,
    ].join('\n');

    if (!ifCondition) return new RenderFragment(guarded, children.imports, children.validations);
    const renderedCondition = parseServerTargetCondition(
        ifCondition,
        context.variables,
        () => parseCondition(ifCondition, context.variables).validations,
        context.validations.at(element, 'if'),
    );
    return new RenderFragment(
        `${indent.firstLine}if (${renderedCondition.rendered}) {\n${guarded}\n${indent.firstLine}}`,
        children.imports,
        [...renderedCondition.validations, ...children.validations],
    );
}

/**
 * Generate the markdown element module for a page (DL#257). The module exports
 * `renderMarkdown(vs, md)`, rendered with the same merged ViewState as `renderToStream`.
 */
export function generateMarkdownElementFile(jayFile: JayHtmlSourceFile): WithValidations<string> {
    const rootElement = ensureSingleChildElement(jayFile.body);
    if (!rootElement.val) return new WithValidations('', rootElement.validations);

    const headlessImports = jayFile.headlessImports?.filter((h) => !h.key) ?? [];
    const headlessContractNames = new Set(headlessImports.map((h) => h.contractName));
    // Same coordinates as the server target, so instance keys match `__headlessInstances`.
    assignCoordinates(jayFile.body, { headlessContractNames });

    const selectionMode = hasMain(jayFile.body);
    const context: MarkdownContext = {
        variables: new Variables(jayFile.types).asLexical(),
        indent: new Indent('    '),
        headlessContractNames,
        headlessImports,
        headlessInstanceCounter: { count: 0 },
        asyncCounter: { count: 0 },
        varMappings: {},
        insideForEach: false,
        selected: !selectionMode,
        selectionMode,
        validations: new ServerValidations(),
    };

    const rendered = renderMarkdownElement(rootElement.val as HTMLElement, context);
    // DL#253 / DL#296: invalid bindings were reported to the collector; the file gets no output.
    if (context.validations.messages.length > 0)
        return new WithValidations('', [...rendered.validations, ...context.validations.messages]);

    const importParts: string[] = [];
    if (rendered.imports.has(Import.markdownOfServer)) importParts.push('markdownOf');
    importParts.push('type MarkdownBuilder');

    const file = [
        `import {${importParts.join(', ')}} from "@jay-framework/ssr-runtime";`,
        // ViewState types are not emitted: the module reads the same merged ViewState as the server
        // element, and headless instance ViewStates are read as `any`.
        `export async function renderMarkdown(vs: any, md: MarkdownBuilder): Promise<void> {
${rendered.rendered}
}`,
    ]
        .filter((_) => _ !== null && _ !== '')
        .join('\n\n');

    return new WithValidations(file, rendered.validations);
}
