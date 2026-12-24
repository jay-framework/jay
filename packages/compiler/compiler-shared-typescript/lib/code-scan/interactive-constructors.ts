import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';
import {
    JAY_COMPONENT,
    JAY_FULLSTACK_COMPONENTS,
    MAKE_JAY_COMPONENT,
    MAKE_JAY_STACK_COMPONENT,
} from '@jay-framework/compiler-shared';
import {
    isFunctionCallVariableRoot,
    isFunctionVariableRoot,
    isImportModuleVariableRoot,
} from '../binding/name-binding-resolver';
import type { ParsedSource } from '../sources/parsed-source';
import { resolveKnown } from './resolve-known';

const { forEachChild, isCallExpression, isStringLiteral } = tsBridge;

/**
 * The functions that run in the browser: `makeJayComponent(render, ctor)` and
 * `makeJayStackComponent()….withInteractive(ctor)`. The constructor and the builder can each be inline
 * or a name bound in the same file.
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
    if (isImported(source, call.expression, JAY_COMPONENT, MAKE_JAY_COMPONENT))
        return call.arguments[1];
    const builder = methodReceiver(source, call, 'withInteractive');
    return builder && isStackBuilder(source, builder) ? call.arguments[0] : undefined;
}

/** `call` is `makeJayStackComponent()` or a builder method called on its result. */
function isStackBuilder(source: ParsedSource, call: ts.CallExpression): boolean {
    const followed = new Set<ts.CallExpression>();
    let current: ts.CallExpression | undefined = call;
    while (current && !followed.has(current)) {
        if (
            isImported(
                source,
                current.expression,
                JAY_FULLSTACK_COMPONENTS,
                MAKE_JAY_STACK_COMPONENT,
            )
        )
            return true;
        followed.add(current);
        current = methodReceiver(source, current);
    }
    return false;
}

/** The call whose result `call` invokes a method on: `a()` for `a().b()`, also through variables. */
function methodReceiver(
    source: ParsedSource,
    call: ts.CallExpression,
    method?: string,
): ts.CallExpression | undefined {
    const chain = resolveKnown(source, call.expression);
    if (!chain || chain.path.length !== 1 || !isFunctionCallVariableRoot(chain.root))
        return undefined;
    return method === undefined || chain.path[0] === method ? chain.root.node : undefined;
}

function isImported(
    source: ParsedSource,
    expression: ts.Expression,
    module: string,
    name: string,
): boolean {
    const chain = resolveKnown(source, expression);
    return (
        !!chain &&
        chain.path.length === 1 &&
        chain.path[0] === name &&
        isImportModuleVariableRoot(chain.root) &&
        isStringLiteral(chain.root.module) &&
        chain.root.module.text === module
    );
}
