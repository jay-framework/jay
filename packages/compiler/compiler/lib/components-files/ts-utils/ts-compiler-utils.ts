import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';

const {
    visitEachChild,
    createSourceFile,
    ScriptTarget,
    createPrinter,
    NewLineKind,
    EmitHint,
    setTextRange,
} = tsBridge;

const printer: ts.Printer = createPrinter({
    newLine: NewLineKind.LineFeed,
});

export function astToCode(node: ts.Node) {
    return printer.printNode(EmitHint.Unspecified, node, undefined);
}

export function codeToAst(code: string, context: ts.TransformationContext): ts.Node[] {
    let dummySourceFile = createSourceFile('dummy.ts', code, ScriptTarget.Latest, true);

    function visitor(node: ts.Node): ts.Node | ts.Node[] | undefined {
        let updatedNode = setTextRange(node, { pos: -1, end: -1 });
        return visitEachChild(updatedNode, visitor, context);
    }

    return Array.from(visitEachChild(dummySourceFile, visitor, context).statements);
}
