import { promises as fsp } from 'fs';
import path from 'path';
import tsBridge from '@jay-framework/typescript-bridge';
import type * as ts from 'typescript';
import { parseSource, resolveKnown } from '../../lib';

const { forEachChild, isExpression } = tsBridge;

const fixtureDir = path.resolve(__dirname, '../fixtures/common-patterns');

function expressionsIn(sourceFile: ts.SourceFile): ts.Expression[] {
    const expressions: ts.Expression[] = [];
    const visit = (node: ts.Node) => {
        if (isExpression(node)) expressions.push(node);
        forEachChild(node, visit);
    };
    visit(sourceFile);
    return expressions;
}

/**
 * Regression guard for DL#286: `jay-stack validate` crashed on `for (;;)` and object spread. Every
 * expression in the fixture is resolved the way the code validators do; none may throw.
 */
describe('binding resolver on common JS/TS patterns', () => {
    it('resolves every expression without crashing', async () => {
        const filePath = path.join(fixtureDir, 'patterns.ts');
        const source = parseSource(filePath, await fsp.readFile(filePath, 'utf-8'), fixtureDir);

        const crashes = expressionsIn(source.sourceFile).flatMap((expression) => {
            try {
                resolveKnown(source, expression);
                return [];
            } catch (error) {
                return [`${source.lineOf(expression)}: ${(error as Error).message}`];
            }
        });

        expect(crashes).toEqual([]);
    });
});
