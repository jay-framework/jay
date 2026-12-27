import tsBridge from '@jay-framework/typescript-bridge';
import type * as ts from 'typescript';
import {
    analyzingNode,
    CodeAnalysisError,
    codeAnalysisLocation,
    locatingCrashes,
    parseSource,
} from '../../lib';
import { createTsSourceFile } from '../test-utils/ts-source-utils';

const { isCallExpression, forEachChild } = tsBridge;

function firstCall(sourceFile: ts.SourceFile): ts.Node {
    let found: ts.Node | undefined;
    const visit = (node: ts.Node) => {
        if (!found && isCallExpression(node)) found = node;
        forEachChild(node, visit);
    };
    visit(sourceFile);
    return found!;
}

function lineOf(node: ts.Node): number {
    const sourceFile = node.getSourceFile();
    return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}

function caught(run: () => unknown): unknown {
    try {
        run();
    } catch (error) {
        return error;
    }
    throw new Error('expected a throw');
}

describe('analyzingNode', () => {
    const sourceFile = createTsSourceFile('const a = 1;\n\nprobe(a);');
    const call = firstCall(sourceFile);

    it('returns the result when nothing throws', () => {
        expect(analyzingNode(call, () => 42)).toBe(42);
    });

    it('wraps a crash with the node it happened at, keeping the message and cause', () => {
        const cause = new TypeError("Cannot read properties of undefined (reading 'name')");
        const error = caught(() =>
            analyzingNode(call, () => {
                throw cause;
            }),
        ) as CodeAnalysisError;

        expect(error).toBeInstanceOf(CodeAnalysisError);
        expect(lineOf(error.node)).toBe(3);
        expect(error.message).toBe(cause.message);
        expect(error.cause).toBe(cause);
    });

    it('keeps the innermost node when nested', () => {
        const error = caught(() =>
            analyzingNode(sourceFile, () =>
                analyzingNode(call, () => {
                    throw new Error('boom');
                }),
            ),
        ) as CodeAnalysisError;

        expect(error.node).toBe(call);
    });
});

describe('crash reports name the source file and line (DL#286)', () => {
    const projectRoot = '/project';
    const source = parseSource('/project/src/util.ts', 'const a = 1;\n\nprobe(a);', projectRoot);
    const call = firstCall(source.sourceFile);
    const crashAtCall = () =>
        analyzingNode(call, () => {
            throw new TypeError("Cannot read properties of undefined (reading 'kind')");
        });

    it('locatingCrashes names the file and the line of the node', () => {
        expect((caught(() => locatingCrashes(source, crashAtCall)) as Error).message).toBe(
            "Code analysis failed at src/util.ts:3: Cannot read properties of undefined (reading 'kind')",
        );
    });

    it('locatingCrashes names the file when the line is not known', () => {
        const error = caught(() =>
            locatingCrashes(source, () => {
                throw new Error('boom');
            }),
        ) as Error;
        expect(error.message).toBe('Code analysis failed at src/util.ts: boom');
    });

    it('locatingCrashes returns the result when nothing throws', () => {
        expect(locatingCrashes(source, () => 'ok')).toBe('ok');
    });

    it('codeAnalysisLocation gives the project-relative file and line', () => {
        expect(codeAnalysisLocation(caught(crashAtCall), projectRoot)).toBe(' at src/util.ts:3');
    });

    it('codeAnalysisLocation is empty for other errors', () => {
        expect(codeAnalysisLocation(new Error('x'), projectRoot)).toBe('');
        expect(codeAnalysisLocation(undefined, projectRoot)).toBe('');
    });
});
