import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';
import {
    isFunctionCallVariableRoot,
    isGlobalVariableRoot,
    isParamVariableRoot,
} from '../binding/name-binding-resolver';
import type { ParsedSource } from '../sources/parsed-source';
import { resolveKnown } from './resolve-known';

const { isPropertyAccessExpression } = tsBridge;

/**
 * `['lineItems', 'heading']` when `expression` is a ref of `constructor`'s refs parameter, also through
 * `.find(…)` on a collection ref. `undefined` when it is not a ref, or not known to be one.
 */
export function refAccess(
    source: ParsedSource,
    expression: ts.Expression,
    constructor: ts.FunctionLikeDeclarationBase,
): string[] | undefined {
    const refsParameter = constructor.parameters[1];
    const followedCalls = new Set<ts.CallExpression>();
    let current: ts.Expression | undefined = expression;
    while (current) {
        const chain = resolveKnown(source, current);
        if (!chain) return undefined;
        const { root, path } = chain;
        if (isParamVariableRoot(root))
            return root.param === refsParameter && path.length > 0 ? path : undefined;
        if (!isFunctionCallVariableRoot(root) || path.length > 0 || followedCalls.has(root.node))
            return undefined;
        followedCalls.add(root.node);
        const callee = root.node.expression;
        current =
            isPropertyAccessExpression(callee) && callee.name.text === 'find'
                ? callee.expression
                : undefined;
    }
    return undefined;
}

/** Names of the global object: `window.document` is `document`. */
const GLOBAL_OBJECTS = new Set(['window', 'globalThis', 'self']);

/**
 * `expression` is the global `name`, or its property at `path`: aliases followed, not shadowed.
 * `isGlobalAccess(source, node, 'document', ['body', 'style'])` matches `document.body.style`.
 */
export function isGlobalAccess(
    source: ParsedSource,
    expression: ts.Expression,
    name: string,
    path: readonly string[] = [],
): boolean {
    const chain = resolveKnown(source, expression);
    if (!chain || !isGlobalVariableRoot(chain.root)) return false;
    const names = [chain.root.name, ...chain.path];
    while (names.length > 1 && GLOBAL_OBJECTS.has(names[0])) names.shift();
    const expected = [name, ...path];
    return names.length === expected.length && names.every((part, i) => part === expected[i]);
}

/** `expression` is the parameter `param` itself, not a property of it and not a shadowing name. */
export function isParam(
    source: ParsedSource,
    expression: ts.Expression,
    param: ts.ParameterDeclaration,
): boolean {
    const chain = resolveKnown(source, expression);
    return (
        !!chain &&
        chain.path.length === 0 &&
        isParamVariableRoot(chain.root) &&
        chain.root.param === param
    );
}
