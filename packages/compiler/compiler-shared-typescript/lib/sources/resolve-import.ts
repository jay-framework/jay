import path from 'path';
import fs from 'fs';
import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';
import { isRelativeImport } from '../parse/extract-imports';

const {
    isExportDeclaration,
    isImportDeclaration,
    isNamedExports,
    isNamedImports,
    isStringLiteral,
} = tsBridge;

const CODE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs'];
/** ESM TypeScript imports a `.ts` file by the name of its output. */
const OUTPUT_TO_SOURCE: Record<string, string[]> = { '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'] };
/** Appending `.ts` to one of these gives a generated file, not component code. */
const TEMPLATE_IMPORT = /\.jay-(html|contract)$/;

/** Modules named by `import` and `export … from`, without the ones that only bring in types. */
function importedModules(sourceFile: ts.SourceFile): string[] {
    return sourceFile.statements
        .filter(
            (statement) =>
                (isImportDeclaration(statement) && !isTypeOnlyImport(statement)) ||
                (isExportDeclaration(statement) && !isTypeOnlyExport(statement)),
        )
        .map(
            (statement) =>
                (statement as ts.ImportDeclaration | ts.ExportDeclaration).moduleSpecifier,
        )
        .filter((specifier) => specifier && isStringLiteral(specifier))
        .map((specifier) => (specifier as ts.StringLiteral).text);
}

function isTypeOnlyImport({ importClause }: ts.ImportDeclaration): boolean {
    if (!importClause) return false;
    if (importClause.isTypeOnly) return true;
    const { name, namedBindings } = importClause;
    return !name && !!namedBindings && isNamedImports(namedBindings) && allTypes(namedBindings);
}

function isTypeOnlyExport({ isTypeOnly, exportClause }: ts.ExportDeclaration): boolean {
    return isTypeOnly || (!!exportClause && isNamedExports(exportClause) && allTypes(exportClause));
}

function allTypes({ elements }: ts.NamedImports | ts.NamedExports): boolean {
    return elements.length > 0 && [...elements].every((element) => element.isTypeOnly);
}

/** The code files `sourceFile` imports by relative path, inside the project and outside `node_modules`. */
export function relativeCodeImports(sourceFile: ts.SourceFile, projectRoot: string): string[] {
    return importedModules(sourceFile)
        .filter((module) => isRelativeImport(module) && !TEMPLATE_IMPORT.test(module))
        .map((module) => resolveCodeFile(path.resolve(path.dirname(sourceFile.fileName), module)))
        .filter((file): file is string => !!file && isProjectCode(file, projectRoot));
}

function resolveCodeFile(target: string): string | undefined {
    const extension = path.extname(target);
    const withoutExtension = target.slice(0, target.length - extension.length);
    return [
        ...(CODE_EXTENSIONS.includes(extension) ? [target] : []),
        ...CODE_EXTENSIONS.map((ext) => target + ext),
        ...(OUTPUT_TO_SOURCE[extension] ?? []).map((ext) => withoutExtension + ext),
        ...CODE_EXTENSIONS.map((ext) => path.join(target, `index${ext}`)),
    ].find(isFile);
}

function isFile(file: string): boolean {
    return fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
}

function isProjectCode(file: string, projectRoot: string): boolean {
    const segments = path.relative(projectRoot, file).split(path.sep);
    return (
        segments[0] !== '..' &&
        !path.isAbsolute(segments.join(path.sep)) &&
        !segments.includes('node_modules')
    );
}
