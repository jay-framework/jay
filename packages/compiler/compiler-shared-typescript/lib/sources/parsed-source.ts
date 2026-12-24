import path from 'path';
import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';
import type { CodeLocation } from '@jay-framework/compiler-shared';
import { SourceFileBindingResolver } from '../binding/source-file-binding-resolver';
import { createTsSourceFileFromSource } from '../parse/create-ts-source-file-from-source';
import { findComments, type SourceComment } from './comments';
import { suppressionsByLine, type Suppression } from './suppressions';

const { ScriptKind } = tsBridge;

/** One parsed `.ts` / `.js` file. Everything derived from the parse is built on first access, once. */
export interface ParsedSource {
    /** Absolute path. */
    path: string;
    /** Path relative to the project root, for messages. */
    relativePath: string;
    text: string;
    sourceFile: ts.SourceFile;
    readonly resolver: SourceFileBindingResolver;
    readonly comments: readonly SourceComment[];
    /** `jay-allow` directives by the 1-based line they cover. */
    readonly suppressions: ReadonlyMap<number, readonly Suppression[]>;
    /** 1-based line a node starts on. */
    lineOf(node: ts.Node): number;
    /** The location of a finding at `node`. */
    locate(node: ts.Node): CodeLocation;
}

export function parseSource(filePath: string, text: string, projectRoot: string): ParsedSource {
    const sourceFile = createTsSourceFileFromSource(filePath, text, scriptKindOf(filePath));
    const relativePath = path.relative(projectRoot, filePath).split(path.sep).join('/');
    const lineOf = (node: ts.Node) =>
        sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
    const resolver = lazy(() => new SourceFileBindingResolver(sourceFile));
    const comments = lazy(() => findComments(sourceFile));
    const suppressions = lazy(() => suppressionsByLine(comments()));
    return {
        path: filePath,
        relativePath,
        text,
        sourceFile,
        get resolver() {
            return resolver();
        },
        get comments() {
            return comments();
        },
        get suppressions() {
            return suppressions();
        },
        lineOf,
        locate: (node) => ({ file: relativePath, line: lineOf(node) }),
    };
}

function scriptKindOf(filePath: string): ts.ScriptKind {
    switch (path.extname(filePath)) {
        case '.tsx':
            return ScriptKind.TSX;
        case '.jsx':
            return ScriptKind.JSX;
        case '.js':
        case '.mjs':
            return ScriptKind.JS;
        default:
            return ScriptKind.TS;
    }
}

function lazy<T>(create: () => T): () => T {
    let created: { value: T } | undefined;
    return () => (created ??= { value: create() }).value;
}
