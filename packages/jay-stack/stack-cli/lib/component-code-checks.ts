/** Built-in checks on every code file of a component (DL#284): its file and its relative imports. */
import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';
import { isGlobalAccess, type ParsedSource } from '@jay-framework/compiler-shared-typescript';
import type { CodeFinding } from './code-findings';

const {
    forEachChild,
    isBinaryExpression,
    isCallExpression,
    isElementAccessExpression,
    isIdentifier,
    isPropertyAccessExpression,
    isStringLiteralLike,
    SyntaxKind,
} = tsBridge;

export interface ComponentCodeCheckOptions {
    /** Whether `@jay-framework/a11y-validator` is installed (its focus guide is then in the agent-kit). */
    hasA11yValidator: boolean;
}

/** All per-file warnings, by rule. */
export function checkComponentFile(
    source: ParsedSource,
    options: ComponentCodeCheckOptions,
): CodeFinding[] {
    return [
        ...checkDirectDocumentAccess(source),
        ...checkScrollLock(source, options),
        ...checkTouchListeners(source),
        ...checkRawHtmlSinks(source),
    ];
}

// --- AST helpers ---

export function visitNodes(root: ts.Node, visitor: (node: ts.Node) => void): void {
    visitor(root);
    forEachChild(root, (child) => visitNodes(child, visitor));
}

/** The node that names an accessed property (`b` in `a.b` and `a['b']`) or called function. */
function nameNode(node: ts.Node): ts.Node {
    if (isPropertyAccessExpression(node)) return node.name;
    if (isElementAccessExpression(node)) return node.argumentExpression;
    return node;
}

function nameOf(node: ts.Node): string | undefined {
    const name = nameNode(node);
    // `a[b]` has no known name: `b` is a variable.
    if (isIdentifier(name) && !isElementAccessExpression(node)) return name.text;
    return isStringLiteralLike(name) ? name.text : undefined;
}

function isAccess(node: ts.Node): node is ts.PropertyAccessExpression | ts.ElementAccessExpression {
    return isPropertyAccessExpression(node) || isElementAccessExpression(node);
}

function isAssignment(node: ts.Node): node is ts.BinaryExpression {
    return isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.EqualsToken;
}

/** Findings of one rule, at most one per line: one comment covers a line, so one warning is enough. */
function scan(
    source: ParsedSource,
    rule: string,
    messageFor: (node: ts.Node) => string | undefined,
    locationNode: (node: ts.Node) => ts.Node,
): CodeFinding[] {
    const byLine = new Map<number, CodeFinding>();
    visitNodes(source.sourceFile, (node) => {
        const message = messageFor(node);
        if (!message) return;
        const location = source.locate(locationNode(node));
        if (!byLine.has(location.line))
            byLine.set(location.line, { severity: 'warning', rule, location, message });
    });
    return [...byLine.values()].sort((a, b) => a.location.line - b.location.line);
}

// --- dom/direct-access ---

const DOCUMENT_ACCESS = [
    ['getElementById'],
    ['querySelector'],
    ['querySelectorAll'],
    ['getElementsByClassName'],
    ['getElementsByName'],
    ['getElementsByTagName'],
    ['getElementsByTagNameNS'],
    ['createElement'],
    ['body', 'appendChild'],
    ['addEventListener'],
];

export function checkDirectDocumentAccess(source: ParsedSource): CodeFinding[] {
    return scan(
        source,
        'dom/direct-access',
        (node) => {
            if (!isAccess(node)) return undefined;
            const access = DOCUMENT_ACCESS.find((path) =>
                isGlobalAccess(source, node, 'document', path),
            );
            return (
                access &&
                `Direct DOM access "document.${access.join('.')}" — use Jay refs instead. ` +
                    'See agent-kit/developer/component-refs.md.'
            );
        },
        nameNode,
    );
}

// --- dom/body-style-overflow (DL#244) ---

const OVERFLOW_PROPERTIES = ['overflow', 'overflowX', 'overflowY', 'overflow-x', 'overflow-y'];
const SCROLL_ROOTS = ['body', 'documentElement'];

export function checkScrollLock(
    source: ParsedSource,
    { hasA11yValidator }: ComponentCodeCheckOptions,
): CodeFinding[] {
    const guide = hasA11yValidator ? ' See agent-kit/designer/focus-and-dialogs.md.' : '';
    return scan(
        source,
        'dom/body-style-overflow',
        (node) => {
            const lock = scrollLock(source, node);
            return (
                lock &&
                `Scroll lock via ${lock}. Use <dialog>.showModal() with CSS ` +
                    `html:has(dialog:modal) { overflow: hidden }.${guide}`
            );
        },
        (node) => nameNode(isCallExpression(node) ? node.expression : node),
    );
}

function scrollLock(source: ParsedSource, node: ts.Node): string | undefined {
    for (const root of SCROLL_ROOTS) {
        if (isCallExpression(node)) {
            const property = stringArgument(node, 0);
            if (
                property &&
                OVERFLOW_PROPERTIES.includes(property) &&
                isGlobalAccess(source, node.expression, 'document', [root, 'style', 'setProperty'])
            )
                return `document.${root}.style.setProperty('${property}', …)`;
        } else if (isAccess(node)) {
            const property = OVERFLOW_PROPERTIES.find((name) =>
                isGlobalAccess(source, node, 'document', [root, 'style', name]),
            );
            if (property) return `document.${root}.style.${property}`;
        }
    }
    return undefined;
}

function stringArgument(call: ts.CallExpression, index: number): string | undefined {
    const argument = call.arguments[index];
    return argument && isStringLiteralLike(argument) ? argument.text : undefined;
}

// --- gesture/swipe-touch-listener (DL#248) ---

const TOUCH_EVENT = /^touch(start|move|end|cancel)$/;
const TOUCH_HANDLER = /^ontouch(start|move|end|cancel)\$?$/;

export function checkTouchListeners(source: ParsedSource): CodeFinding[] {
    return scan(
        source,
        'gesture/swipe-touch-listener',
        (node) => {
            const listener = touchListener(node);
            return (
                listener &&
                `Touch listener "${listener}" — build swipes with CSS scroll-snap, or pointer events ` +
                    'for drag. See agent-kit/developer/component-refs.md#gestures.'
            );
        },
        (node) =>
            nameNode(isCallExpression(node) ? node.expression : (node as ts.BinaryExpression).left),
    );
}

function touchListener(node: ts.Node): string | undefined {
    if (isCallExpression(node)) {
        const name = nameOf(node.expression);
        const event = stringArgument(node, 0);
        if (name === 'addEventListener' && event && TOUCH_EVENT.test(event))
            return `addEventListener('${event}')`;
        if (isAccess(node.expression) && name && TOUCH_HANDLER.test(name)) return `${name}(`;
    } else if (isAssignment(node) && isAccess(node.left)) {
        const name = nameOf(node.left);
        if (name && TOUCH_HANDLER.test(name)) return `${name} =`;
    }
    return undefined;
}

// --- html/raw-sink (DL#242) ---

export function checkRawHtmlSinks(source: ParsedSource): CodeFinding[] {
    return scan(
        source,
        'html/raw-sink',
        (node) => {
            const sink = rawHtmlSink(source, node);
            return (
                sink &&
                `Raw HTML sink "${sink}". Use a text binding, or an html-content tag with data ` +
                    'sanitized at the source. See agent-kit/developer/html-safety.md.'
            );
        },
        (node) =>
            nameNode(isCallExpression(node) ? node.expression : (node as ts.BinaryExpression).left),
    );
}

function rawHtmlSink(source: ParsedSource, node: ts.Node): string | undefined {
    if (isCallExpression(node)) {
        if (isAccess(node.expression) && nameOf(node.expression) === 'insertAdjacentHTML')
            return 'insertAdjacentHTML(';
        const write = ['write', 'writeln'].find((method) =>
            isGlobalAccess(source, node.expression, 'document', [method]),
        );
        return write && `document.${write}(`;
    }
    if (!isBinaryExpression(node) || !isAccess(node.left)) return undefined;
    const operator = { [SyntaxKind.EqualsToken]: '=', [SyntaxKind.PlusEqualsToken]: '+=' }[
        node.operatorToken.kind as number
    ];
    const property = nameOf(node.left);
    return operator && (property === 'innerHTML' || property === 'outerHTML')
        ? `${property} ${operator}`
        : undefined;
}
