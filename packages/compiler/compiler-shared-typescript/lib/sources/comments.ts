import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';

const { getLeadingCommentRanges, getTrailingCommentRanges, SyntaxKind } = tsBridge;

export interface SourceComment {
    /** Without the comment markers. */
    text: string;
    /** 1-based line the comment starts on. */
    line: number;
    /** The line a directive in the comment is about: its own if it follows code, else the next code line. */
    subjectLine: number;
}

/** The real comments of a file: text inside strings, templates, regular expressions and JSX is not one. */
export function findComments(sourceFile: ts.SourceFile): SourceComment[] {
    const { text } = sourceFile;
    const lineAt = (position: number) =>
        sourceFile.getLineAndCharacterOfPosition(position).line + 1;
    const comments: SourceComment[] = [];
    let previousTokenLine = 0;

    const visitToken = (token: ts.Node) => {
        // JSX text has no trivia: `//` in it is text.
        if (token.kind !== SyntaxKind.JsxText) {
            const ranges = [
                ...(token.pos > 0 ? (getTrailingCommentRanges(text, token.pos) ?? []) : []),
                ...(getLeadingCommentRanges(text, token.pos) ?? []),
            ];
            for (const { pos, end, kind } of ranges) {
                const line = lineAt(pos);
                comments.push({
                    text: text.slice(
                        pos + 2,
                        kind === SyntaxKind.MultiLineCommentTrivia ? end - 2 : end,
                    ),
                    line,
                    subjectLine:
                        line === previousTokenLine ? line : lineAt(token.getStart(sourceFile)),
                });
            }
        }
        previousTokenLine = lineAt(token.end);
    };

    const visit = (node: ts.Node) => {
        if (node.kind >= SyntaxKind.FirstJSDocNode && node.kind <= SyntaxKind.LastJSDocNode) return;
        const children = node.getChildren(sourceFile);
        if (children.length > 0) children.forEach(visit);
        // An empty list (no parameters, no statements) is not a token.
        else if (node.kind !== SyntaxKind.SyntaxList) visitToken(node);
    };
    visit(sourceFile);
    return comments;
}
