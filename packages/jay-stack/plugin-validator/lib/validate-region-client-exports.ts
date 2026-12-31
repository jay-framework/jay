import fs from 'fs';
import path from 'path';
import { ts } from '@jay-framework/typescript-bridge';
import type { TypeScript } from '@jay-framework/typescript-bridge';
import type { PluginContext, ValidationResult } from './types';

/**
 * The script of a page imports the component of each `<jay:…>` region from the `./client` entry, also when it
 * renders on the server only. If the export is missing, the script fails and nothing on the page is interactive.
 *
 * Reads the built entries. A component that it can't find there is not reported, and neither is a plugin
 * without a `./client` entry (DL#179).
 */
export function validateRegionClientExports(
    context: PluginContext,
    entries: { server: string | undefined; client: string | undefined },
    result: ValidationResult,
): void {
    const { server, client } = entries;
    if (!context.isNpmPackage || !server || !client) return;
    const { contracts = [], dynamic_contracts = [] } = context.manifest;
    const components = [
        ...contracts.map((contract, i) => ({ ...contract, location: `contracts[${i}]` })),
        ...[dynamic_contracts].flat().map((contract) => ({
            component: contract.component,
            name: contract.prefix,
            location: `dynamic_contracts[${contract.prefix}]`,
        })),
    ];
    const exported = exportedNames(parseFile(client));
    if (!exported) return;
    for (const { component, name, location } of components) {
        if (!component || exported.has(component) || !canBeRegion(server, component)) continue;
        result.errors.push({
            type: 'export-mismatch',
            message:
                `Component "${component}" of contract "${name}" is not exported from the "./client" entry, ` +
                `so a page with a <jay:…> region of it fails in the browser`,
            location: `plugin.yaml ${location}`,
            suggestion:
                `Export "${component}" from lib/index.client.ts. If it renders on the server only: ` +
                `export const ${component} = makeJayStackComponent().withProps<Props>();`,
        });
    }
}

/** Is it built with `makeJayStackComponent`, without `withLoadParams`? With it, the component is for a page. */
function canBeRegion(entry: string, component: string): boolean {
    let node = findValue(entry, component);
    while (node && ts.isCallExpression(node)) {
        const callee: TypeScript.Expression = node.expression;
        if (!ts.isPropertyAccessExpression(callee))
            return ts.isIdentifier(callee) && callee.text === 'makeJayStackComponent';
        if (callee.name.text === 'withLoadParams') return false;
        node = callee.expression;
    }
    return false;
}

/** The value of an exported constant, also if it is in another file of the build. */
function findValue(
    file: string,
    exportName: string,
    visited = new Set<string>(),
): TypeScript.Expression | undefined {
    const key = `${file}:${exportName}`;
    if (visited.has(key) || !fs.existsSync(file)) return undefined;
    visited.add(key);
    const { statements } = parseFile(file);
    const inModule = (specifier: TypeScript.Expression, name: string) =>
        ts.isStringLiteral(specifier) && specifier.text.startsWith('.')
            ? findValue(path.resolve(path.dirname(file), specifier.text), name, visited)
            : undefined;

    let localName = exportName;
    for (const statement of statements) {
        if (!ts.isExportDeclaration(statement)) continue;
        const { exportClause, moduleSpecifier } = statement;
        if (!exportClause && moduleSpecifier) {
            const found = inModule(moduleSpecifier, exportName);
            if (found) return found;
        }
        if (!exportClause || !ts.isNamedExports(exportClause)) continue;
        const element = exportClause.elements.find((e) => e.name.text === exportName);
        if (!element) continue;
        localName = (element.propertyName ?? element.name).text;
        if (moduleSpecifier) return inModule(moduleSpecifier, localName);
    }
    for (const statement of statements) {
        if (ts.isVariableStatement(statement)) {
            const declaration = statement.declarationList.declarations.find(
                ({ name }) => ts.isIdentifier(name) && name.text === localName,
            );
            if (declaration) return declaration.initializer;
        }
        if (ts.isImportDeclaration(statement)) {
            const bindings = statement.importClause?.namedBindings;
            if (!bindings || !ts.isNamedImports(bindings)) continue;
            const element = bindings.elements.find((e) => e.name.text === localName);
            if (element)
                return inModule(
                    statement.moduleSpecifier,
                    (element.propertyName ?? element.name).text,
                );
        }
    }
    return undefined;
}

/** The names a file exports. `undefined` if it has an `export *`, because these names aren't known. */
function exportedNames({ statements }: TypeScript.SourceFile): Set<string> | undefined {
    const names = new Set<string>();
    for (const statement of statements) {
        if (ts.isExportDeclaration(statement)) {
            const { exportClause } = statement;
            if (!exportClause) return undefined;
            if (ts.isNamedExports(exportClause))
                exportClause.elements.forEach((e) => names.add(e.name.text));
            else names.add(exportClause.name.text);
        } else if (
            ts.isVariableStatement(statement) &&
            statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        ) {
            for (const { name } of statement.declarationList.declarations)
                if (ts.isIdentifier(name)) names.add(name.text);
        }
    }
    return names;
}

function parseFile(file: string): TypeScript.SourceFile {
    return ts.createSourceFile(file, fs.readFileSync(file, 'utf-8'), ts.ScriptTarget.Latest);
}
