import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';

const {
    isFunctionExpression,
    isArrowFunction,
    isFunctionDeclaration,
    isMethodDeclaration,
    isConstructorDeclaration,
    isGetAccessorDeclaration,
    isSetAccessorDeclaration,
} = tsBridge;

export function isFunctionLikeDeclarationBase(
    node: ts.Node,
): node is ts.Expression & ts.FunctionLikeDeclarationBase {
    return (
        isFunctionExpression(node) ||
        isArrowFunction(node) ||
        isFunctionDeclaration(node) ||
        isMethodDeclaration(node) ||
        isConstructorDeclaration(node) ||
        isGetAccessorDeclaration(node) ||
        isSetAccessorDeclaration(node)
    );
}
