import fs from 'fs';
import path from 'path';
import { findComponentFile } from './component-file';
import { parseSource, type ParsedSource } from './parsed-source';
import { relativeCodeImports } from './resolve-import';

/** The code of one component: its file and everything it imports by relative path. */
export interface ComponentCode {
    entry: ParsedSource;
    /** `entry` first, then its relative imports, transitively; each file once. */
    files: ParsedSource[];
}

/** Parses each file once. Create one per run: it never re-reads a file. */
export class SourceFileCache {
    private readonly sources = new Map<string, ParsedSource | undefined>();
    private readonly components = new Map<string, ComponentCode | undefined>();

    constructor(private readonly projectRoot: string) {}

    /** `undefined` if the file cannot be read. */
    get(filePath: string): ParsedSource | undefined {
        const absolutePath = path.resolve(this.projectRoot, filePath);
        if (!this.sources.has(absolutePath))
            this.sources.set(absolutePath, this.read(absolutePath));
        return this.sources.get(absolutePath);
    }

    /** The code of the component that renders `jayHtmlPath`; `undefined` if it has none. */
    componentCode(jayHtmlPath: string): ComponentCode | undefined {
        const entryPath = findComponentFile(jayHtmlPath);
        if (!entryPath) return undefined;
        if (!this.components.has(entryPath))
            this.components.set(entryPath, this.collect(entryPath));
        return this.components.get(entryPath);
    }

    private collect(entryPath: string): ComponentCode | undefined {
        const entry = this.get(entryPath);
        if (!entry) return undefined;
        const files = new Set<ParsedSource>();
        const add = (source: ParsedSource) => {
            if (files.has(source)) return;
            files.add(source);
            for (const imported of relativeCodeImports(source.sourceFile, this.projectRoot)) {
                const importedSource = this.get(imported);
                if (importedSource) add(importedSource);
            }
        };
        add(entry);
        return { entry, files: [...files] };
    }

    private read(absolutePath: string): ParsedSource | undefined {
        let text: string;
        try {
            text = fs.readFileSync(absolutePath, 'utf-8');
        } catch {
            return undefined;
        }
        return parseSource(absolutePath, text, this.projectRoot);
    }
}
