import type * as ts from 'typescript';
import { createTsSourceFileFromSource } from '../../lib';

export function createTsSourceFile(code: string): ts.SourceFile {
    return createTsSourceFileFromSource('dummy.ts', code);
}
