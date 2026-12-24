import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';
import { camelCase } from '@jay-framework/compiler-shared';
import type { JayHtmlValidationContext } from '@jay-framework/compiler-shared';
import {
    interactiveConstructors,
    isFunctionVariableRoot,
    isParam,
    refAccess,
    resolveKnown,
    type ParsedSource,
} from '@jay-framework/compiler-shared-typescript';
import {
    canTakeFocus,
    hasAncestor,
    hasAttribute,
    isComponentTag,
    isFormControl,
    isStaticallyDisabled,
    tagOf,
} from '../dom.js';
import type { Report } from './focus-rules.js';

const {
    forEachChild,
    isBinaryExpression,
    isCallExpression,
    isPropertyAccessExpression,
    isStringLiteralLike,
    SyntaxKind,
} = tsBridge;

/**
 * DL#279 — `focus-non-focusable-ref`: the interactive constructor calls `.focus()` inside
 * `refs.<path>.exec$(…)` (or `refs.<path>.find(…)?.exec$(…)`), but the element with that `ref` in
 * the jay-html cannot take focus, so the call does nothing. Reads the parsed code of `ctx.code`
 * (DL#284); what the code refers to is unknown ⇒ no finding.
 */

const RULE = 'focus-non-focusable-ref';

interface FocusCall {
    /** The ref path after the refs parameter, e.g. `['lineItems', 'heading']`. */
    refPath: string[];
    node: ts.CallExpression;
}

export function checkFocusOnNonFocusableRef(
    ctx: JayHtmlValidationContext,
    elements: any[],
    report: Report,
): void {
    const source = ctx.code?.entry;
    if (!source) return;
    const elementsByRef = refElements(elements);
    if (elementsByRef.size === 0) return;

    const headlessKeys = new Set(
        ctx.headlessImports.flatMap((imp) => (imp.key ? [imp.key, camelCase(imp.key)] : [])),
    );
    for (const { refPath, node } of findFocusCalls(source)) {
        if (headlessKeys.has(refPath[0])) continue;
        const ref = refPath.join('.');
        for (const el of elementsByRef.get(ref) ?? []) {
            if (isComponentTag(el) || canTakeFocus(el)) continue;
            const tag = tagOf(el);
            report(RULE, {
                message: `.focus() on refs.${ref} does nothing: <${tag} ref="${el.getAttribute('ref')}"> in ${ctx.filePath} cannot take focus.`,
                suggestion: suggestionFor(el),
                element: `<${tag}>`,
                attribute: 'ref',
                rule: `a11y/${RULE}`,
                location: source.locate(node),
            });
        }
    }
}

function suggestionFor(el: any): string {
    return isFormControl(el) && isStaticallyDisabled(el)
        ? 'A disabled control cannot take focus, even with a tabindex: enable it first, or focus another element.'
        : 'Add tabindex="-1" to the element: it can then take focus from code and stays out of the Tab order.';
}

// --- jay-html refs ---

/**
 * The `refs` key of a `ref` attribute: each dotted segment camelCased, as the compiler names page refs
 * (`jay-html-compiler.ts:392-393`) and nests dotted ones (`:373-376`).
 */
function refKey(ref: string): string {
    return ref
        .split('.')
        .map((segment) => camelCase(segment.trim()))
        .join('.');
}

/** A `<jay:…>` tag: the compiler gives the template inside it its own refs (`jay-html-compiler.ts:945-976`). */
function isJayInstance(el: any): boolean {
    return tagOf(el).startsWith('jay:');
}

/** Elements by page ref; a ref inside a `<jay:…>` instance belongs to the instance, not to the page. */
function refElements(elements: any[]): Map<string, any[]> {
    const byRef = new Map<string, any[]>();
    for (const el of elements) {
        if (!hasAttribute(el, 'ref') || hasAncestor(el, isJayInstance)) continue;
        const key = refKey(el.getAttribute('ref') ?? '');
        byRef.set(key, [...(byRef.get(key) ?? []), el]);
    }
    return byRef;
}

// --- component code ---

function findFocusCalls(source: ParsedSource): FocusCall[] {
    return interactiveConstructors(source).flatMap((constructor) =>
        descendants(constructor).flatMap((node) => {
            const receiver = methodReceiver(node, 'exec$');
            const refPath = receiver && refAccess(source, receiver, constructor);
            const focusCall = refPath && ineffectiveFocus(source, node as ts.CallExpression);
            return focusCall ? [{ refPath, node: focusCall }] : [];
        }),
    );
}

/** The first `.focus()` on the element an `exec$` callback gets, unless its `tabindex` is set before that. */
function ineffectiveFocus(
    source: ParsedSource,
    execCall: ts.CallExpression,
): ts.CallExpression | undefined {
    const [argument] = execCall.arguments;
    const callback = argument && resolveKnown(source, argument);
    if (!callback || callback.path.length > 0 || !isFunctionVariableRoot(callback.root))
        return undefined;
    const { func } = callback.root;
    const [element] = func.parameters;
    if (!element) return undefined;
    const isElement = (expression: ts.Expression | undefined) =>
        !!expression && isParam(source, expression, element);
    for (const node of descendants(func)) {
        if (setsTabIndex(node, isElement)) return undefined;
        if (isElement(methodReceiver(node, 'focus'))) return node as ts.CallExpression;
    }
    return undefined;
}

/** `el.tabIndex = …` or `el.setAttribute('tabindex', …)`. */
function setsTabIndex(
    node: ts.Node,
    isElement: (expression: ts.Expression | undefined) => boolean,
): boolean {
    if (isBinaryExpression(node))
        return (
            node.operatorToken.kind === SyntaxKind.EqualsToken &&
            isPropertyAccessExpression(node.left) &&
            node.left.name.text === 'tabIndex' &&
            isElement(node.left.expression)
        );
    const receiver = methodReceiver(node, 'setAttribute');
    const name = receiver && (node as ts.CallExpression).arguments[0];
    return (
        !!name &&
        isStringLiteralLike(name) &&
        name.text.toLowerCase() === 'tabindex' &&
        isElement(receiver)
    );
}

/** `x` when `node` is the call `x.<method>(…)`. */
function methodReceiver(node: ts.Node, method: string): ts.Expression | undefined {
    return isCallExpression(node) &&
        isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === method
        ? node.expression.expression
        : undefined;
}

/** All nodes under `root`, in source order. */
function descendants(root: ts.Node): ts.Node[] {
    const nodes: ts.Node[] = [];
    const visit = (node: ts.Node) => {
        nodes.push(node);
        forEachChild(node, visit);
    };
    forEachChild(root, visit);
    return nodes;
}
