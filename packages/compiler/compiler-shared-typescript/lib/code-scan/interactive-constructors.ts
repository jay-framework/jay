import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';
import { JAY_COMPONENT } from '@jay-framework/compiler-shared';
import {
    isFunctionVariableRoot,
    isImportModuleVariableRoot,
} from '../binding/name-binding-resolver';
import type { ParsedSource } from '../sources/parsed-source';
import { resolveKnown } from './resolve-known';

const { forEachChild, isCallExpression, isPropertyAccessExpression, isStringLiteral } = tsBridge;

/**
 * The functions that run in the browser: `makeJayComponent(render, ctor)` and
 * `….withInteractive(ctor)`, inline or by a name bound in the same file.
 */
export function interactiveConstructors(source: ParsedSource): ts.FunctionLikeDeclarationBase[] {
    const constructors = new Set<ts.FunctionLikeDeclarationBase>();
    const visit = (node: ts.Node) => {
        const argument = isCallExpression(node) ? constructorArgument(source, node) : undefined;
        const root = argument && resolveKnown(source, argument);
        if (root && root.path.length === 0 && isFunctionVariableRoot(root.root))
            constructors.add(root.root.func);
        forEachChild(node, visit);
    };
    visit(source.sourceFile);
    return [...constructors];
}

function constructorArgument(source: ParsedSource, call: ts.CallExpression) {
    const callee = call.expression;
    // By name: the builder is often a variable or a wrapper, and no other API has this method.
    if (isPropertyAccessExpression(callee) && callee.name.text === 'withInteractive')
        return call.arguments[0];
    return isMakeJayComponent(source, callee) ? call.arguments[1] : undefined;
}

function isMakeJayComponent(source: ParsedSource, callee: ts.Expression): boolean {
    const chain = resolveKnown(source, callee);
    return (
        !!chain &&
        chain.path.length === 1 &&
        chain.path[0] === 'makeJayComponent' &&
        isImportModuleVariableRoot(chain.root) &&
        isStringLiteral(chain.root.module) &&
        chain.root.module.text === JAY_COMPONENT
    );
}
