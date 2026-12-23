import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';
const { createPrinter, NewLineKind } = tsBridge;
import { JayRollupConfig } from '../common/types';
import path from 'node:path';
import {
    compileFunctionSplitPatternsBlock,
    FunctionRepositoryBuilder,
} from '@jay-framework/compiler';
import { createTsSourceFileFromSource } from '@jay-framework/compiler-shared-typescript';
import { CompiledPattern } from '@jay-framework/compiler';
import fs from 'fs';
import { CompilerSourceFile } from '@jay-framework/compiler-shared';
import { getLogger } from '@jay-framework/logger';

export class JayPluginContext {
    readonly projectRoot: string;
    readonly outputDir: string;
    readonly tsPrinter: ts.Printer;
    readonly compilerPatterns: CompiledPattern[];
    readonly jayFileCache = new Map<string, CompilerSourceFile>();
    readonly globalFunctionsRepository: FunctionRepositoryBuilder;
    private readonly preRenderedPrefix: string | undefined;
    private readonly pagesRoot: string | undefined;

    constructor(readonly jayOptions: JayRollupConfig = {}) {
        this.projectRoot = path.dirname(jayOptions.tsConfigFilePath ?? process.cwd());
        this.outputDir = jayOptions.outputDir && path.join(this.projectRoot, jayOptions.outputDir);
        if (jayOptions.buildFolder && jayOptions.pagesRoot) {
            this.preRenderedPrefix = path.resolve(jayOptions.buildFolder, 'pre-rendered');
            this.pagesRoot = path.resolve(jayOptions.pagesRoot);
        }
        this.tsPrinter = createPrinter({ newLine: NewLineKind.LineFeed });
        let compilerPatternsParseResult = compileFunctionSplitPatternsBlock(
            (jayOptions.compilerPatternFiles || []).map((fileName) => {
                let fileContent = fs.readFileSync(fileName, { encoding: 'utf8' });
                return createTsSourceFileFromSource(fileName, fileContent);
            }),
        );
        if (compilerPatternsParseResult.validations.length > 0)
            throw new Error(
                'failed to parse or validate compilerPatternFiles. \n' +
                    compilerPatternsParseResult.validations.join('\n'),
            );
        this.compilerPatterns = compilerPatternsParseResult.val;
        this.globalFunctionsRepository = new FunctionRepositoryBuilder();
    }

    cacheJayFile(id: string, jayFile: CompilerSourceFile): CompilerSourceFile {
        getLogger().info(`[cache] set ${id}`);
        this.jayFileCache.set(id, jayFile);
        return jayFile;
    }

    getCachedJayFile(id: string): CompilerSourceFile {
        const jayFile = this.jayFileCache.get(id);
        if (Boolean(jayFile)) {
            getLogger().info(`[cache] hit ${id}`);
        }
        return jayFile;
    }

    deleteCachedJayFile(id: string): boolean {
        return this.jayFileCache.delete(id);
    }

    /**
     * Map a file path to its source directory. For pre-rendered files
     * (under build/pre-rendered/), maps back to the original source pages directory.
     * For source files, returns path.dirname(filePath) unchanged.
     */
    resolveSourceDir(filePath: string): string {
        const dir = path.dirname(filePath);
        if (this.preRenderedPrefix && this.pagesRoot && dir.startsWith(this.preRenderedPrefix)) {
            const routeRelative = path.relative(this.preRenderedPrefix, dir);
            return path.join(this.pagesRoot, routeRelative);
        }
        return dir;
    }
}
