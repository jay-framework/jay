import path from 'path';
import type * as ts from 'typescript';
import type { ParsedSource } from './parsed-source';

/** A crash while analysing code, with the node the analysis was at, so the report can name the file and line. */
export class CodeAnalysisError extends Error {
    constructor(
        readonly node: ts.Node,
        readonly cause: unknown,
    ) {
        super(cause instanceof Error ? cause.message : String(cause));
        this.name = 'CodeAnalysisError';
    }
}

/** Runs `analyze`; a crash is rethrown as a `CodeAnalysisError` at `node`, unless a nested call already located it. */
export function analyzingNode<T>(node: ts.Node, analyze: () => T): T {
    try {
        return analyze();
    } catch (error) {
        if (error instanceof CodeAnalysisError) throw error;
        throw new CodeAnalysisError(node, error);
    }
}

/**
 * Runs `check` on `source`. A crash is rethrown naming the file, and the line when the analysis knew
 * the node: `Code analysis failed at src/util.ts:12: <message>` (DL#288).
 */
export function locatingCrashes<T>(source: ParsedSource, check: () => T): T {
    try {
        return check();
    } catch (error) {
        const line = error instanceof CodeAnalysisError ? `:${source.lineOf(error.node)}` : '';
        const message = error instanceof Error ? error.message : String(error);
        throw Object.assign(
            new Error(`Code analysis failed at ${source.relativePath}${line}: ${message}`),
            { cause: error },
        );
    }
}

/**
 * ` at <file>:<line>` for a `CodeAnalysisError`, relative to `projectRoot`; `''` for any other error.
 * Duck-typed: a plugin may bundle its own copy of this package, so `instanceof` can miss.
 */
export function codeAnalysisLocation(error: unknown, projectRoot: string): string {
    const node = (error as { node?: ts.Node } | undefined)?.node;
    const sourceFile = node?.getSourceFile?.();
    if (!sourceFile) return '';
    const file = path.relative(projectRoot, sourceFile.fileName).split(path.sep).join('/');
    const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
    return ` at ${file}:${line}`;
}
