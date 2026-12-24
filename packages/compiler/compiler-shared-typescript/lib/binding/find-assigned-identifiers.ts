import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';

const {
    forEachChild,
    isArrayLiteralExpression,
    isBinaryExpression,
    isForInStatement,
    isForOfStatement,
    isIdentifier,
    isObjectLiteralExpression,
    isParenthesizedExpression,
    isPostfixUnaryExpression,
    isPrefixUnaryExpression,
    isPropertyAssignment,
    isShorthandPropertyAssignment,
    isSpreadAssignment,
    isSpreadElement,
    isVariableDeclarationList,
    SyntaxKind,
} = tsBridge;

/** Every identifier that is the target of an assignment, `++` / `--`, or a `for (x of …)` without a declaration. */
export function findAssignedIdentifiers(sourceFile: ts.SourceFile): ts.Identifier[] {
    const identifiers: ts.Identifier[] = [];
    const visit = (node: ts.Node) => {
        const target = assignmentTarget(node);
        if (target) identifiers.push(...targetIdentifiers(target));
        forEachChild(node, visit);
    };
    visit(sourceFile);
    return identifiers;
}

function assignmentTarget(node: ts.Node): ts.Expression | undefined {
    if (isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind)) return node.left;
    if (
        (isPrefixUnaryExpression(node) || isPostfixUnaryExpression(node)) &&
        (node.operator === SyntaxKind.PlusPlusToken || node.operator === SyntaxKind.MinusMinusToken)
    )
        return node.operand;
    if (
        (isForOfStatement(node) || isForInStatement(node)) &&
        !isVariableDeclarationList(node.initializer)
    )
        return node.initializer;
    return undefined;
}

function isAssignmentOperator(kind: ts.SyntaxKind): boolean {
    return kind >= SyntaxKind.FirstAssignment && kind <= SyntaxKind.LastAssignment;
}

/** The identifiers a target binds; a property target (`a.b = …`) assigns no variable. */
function targetIdentifiers(target: ts.Expression): ts.Identifier[] {
    if (isIdentifier(target)) return [target];
    if (isParenthesizedExpression(target) || isSpreadElement(target))
        return targetIdentifiers(target.expression);
    // A default inside a pattern: `[a = 1] = …`
    if (isBinaryExpression(target)) return targetIdentifiers(target.left);
    if (isArrayLiteralExpression(target)) return target.elements.flatMap(targetIdentifiers);
    if (isObjectLiteralExpression(target))
        return target.properties.flatMap((property) => {
            if (isShorthandPropertyAssignment(property)) return [property.name];
            if (isPropertyAssignment(property)) return targetIdentifiers(property.initializer);
            if (isSpreadAssignment(property)) return targetIdentifiers(property.expression);
            return [];
        });
    return [];
}
