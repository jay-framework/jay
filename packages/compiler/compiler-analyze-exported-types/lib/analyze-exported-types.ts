import fs from 'fs';
import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';
const {
    isCallExpression,
    isFunctionDeclaration,
    isIdentifier,
    SyntaxKind,
    isStringLiteral,
    isQualifiedName,
    isTypeReferenceNode,
    isPropertySignature,
    convertCompilerOptionsFromJson,
    createProgram,
    createLanguageService,
    createDocumentRegistry,
    ScriptSnapshot,
    getDefaultLibFilePath,
    sys,
    isImportDeclaration,
    isInterfaceDeclaration,
    isNamedImports,
    isTypeAliasDeclaration,
    isVariableDeclaration,
    isVariableStatement,
    parseConfigFileTextToJson,
} = tsBridge;
import { resolveTsConfig, ResolveTsConfigOptions } from './resolve-ts-config';
import {
    JAY_COMPONENT,
    JAY_FULLSTACK_COMPONENTS,
    JayArrayType,
    JayComponentApiMember,
    JayComponentType,
    JayElementConstructorType,
    JayElementType,
    JayObjectType,
    JayType,
    JayUnknown,
    MAKE_JAY_COMPONENT,
    MAKE_JAY_STACK_COMPONENT,
    resolvePrimitiveType,
} from '@jay-framework/compiler-shared';
export * from './resolve-ts-config';

function getTypeName(typeName: ts.Identifier | ts.QualifiedName): string {
    if (isIdentifier(typeName)) return typeName.text;
    else if (isQualifiedName(typeName))
        return `${getTypeName(typeName.left)}.${typeName.right.text}`;
    return '';
}

function getJayType(typeNode: ts.TypeNode, types: JayType[]): JayType {
    let propType = resolvePrimitiveType(typeNode.getText());
    if (propType === JayUnknown && isTypeReferenceNode(typeNode)) {
        const typeName = getTypeName(typeNode.typeName);
        if (typeName === 'Array' && typeNode.typeArguments.length > 0)
            propType = new JayArrayType(getJayType(typeNode.typeArguments[0], types));
        else propType = types.find((_) => _.name === getTypeName(typeNode.typeName)) ?? JayUnknown;
    }
    return propType;
}

function getInterfaceJayType(
    interfaceDeclaration: ts.InterfaceDeclaration,
    types: JayType[],
): JayObjectType {
    let props = {};
    const jayObjectType = new JayObjectType(interfaceDeclaration.name.text, props);
    interfaceDeclaration.members
        .filter((member) => isPropertySignature(member) && isIdentifier(member.name))
        .forEach((member) => {
            let property = member as ts.PropertySignature;
            let name = member.name as ts.Identifier;
            let propKey = name.text;
            props[propKey] = getJayType(property.type, [...types, jayObjectType]);
        });

    return jayObjectType;
}

function getElementConstructorType(name: string, typeName: string): JayElementConstructorType {
    return new JayElementConstructorType(name, typeName);
}

function getComponentType(
    tsTypeChecker: ts.TypeChecker,
    name: string,
    componentType: ts.Type,
): JayComponentType {
    let properties = componentType.getProperties();
    let componentAPIs: Array<JayComponentApiMember> = [];
    for (let property of properties) {
        let type = tsTypeChecker.getTypeAtLocation(property.getDeclarations()[0]);
        if (JayComponentProperties[property.getName()]) {
            // JayComponent property, ignore it
        } else {
            if (type.getSymbol().getName() === 'EventEmitter')
                componentAPIs.push(new JayComponentApiMember(property.getName(), true));
            else componentAPIs.push(new JayComponentApiMember(property.getName(), false));
        }
    }

    return new JayComponentType(name, componentAPIs);
}

function autoAddExtension(filename: string) {
    if (fs.existsSync(filename + '.ts')) return filename + '.ts';
    else if (fs.existsSync(filename + '.tsx')) return filename + '.tsx';
    else if (fs.existsSync(filename + '.d.ts')) return filename + '.d.ts';
    else if (fs.existsSync(filename) && fs.statSync(filename).isDirectory())
        throw new Error(
            `"${filename}" is a directory. The src attribute must point to the component file, e.g. "${filename}/${filename.split('/').pop()}"`,
        );
    else if (fs.existsSync(filename)) return filename;
    else throw new Error(`File not found. Tried ${filename}, ${filename}.ts and ${filename}.d.ts`);
}

const RESOLVABLE_SUFFIXES = ['', '.ts', '.tsx', '.d.ts'];

function anyFormExists(filename: string): boolean {
    return RESOLVABLE_SUFFIXES.some((suffix) => fs.existsSync(filename + suffix));
}

function isOrSubclassOf(type: ts.Type, ofClass: string): boolean {
    if (type.symbol?.name === ofClass) return true;

    for (let baseType of type.getBaseTypes() || [])
        if (baseType.symbol?.name === ofClass) return true;

    return false;
}

const JayComponentProperties = {
    element: true,
    update: true,
    mount: true,
    unmount: true,
    addEventListener: true,
    removeEventListener: true,
    viewState: true,
};

function loadTSCompilerOptions(options: ResolveTsConfigOptions = {}) {
    let tsConfigPath = resolveTsConfig(options);
    let loadedTSConfig = fs.readFileSync(tsConfigPath, 'utf8');
    let tsConfig = parseConfigFileTextToJson('tsconfig.json', loadedTSConfig);
    return convertCompilerOptionsFromJson(tsConfig.config.compilerOptions, tsConfigPath).options;
}

function findRootCallIdentifier(node: ts.CallExpression): ts.Identifier | undefined {
    let expr: ts.Node = node.expression;
    while (expr) {
        if (isIdentifier(expr)) return expr;
        if (isCallExpression(expr)) {
            expr = expr.expression;
        } else if ('expression' in expr) {
            expr = (expr as any).expression;
        } else {
            return undefined;
        }
    }
    return undefined;
}

/**
 * Determines whether a call-expression chain ultimately roots at `makeJayStackComponent`.
 * Handles both the single-chain form:
 *     export const x = makeJayStackComponent().withProps()...withInteractive(...)
 * and the two-step-builder form, where the chain is split across variables:
 *     const builder = makeJayStackComponent().withProps()...withFastRender();
 *     export const x = builder.withInteractive(...);
 * In the latter case the chain's root identifier is the local `builder` variable, so we
 * follow its initializer transitively until we hit `makeJayStackComponent` (or give up).
 */
function chainRootsAtMakeJayStackComponent(
    initializer: ts.Expression,
    tsTypeChecker: ts.TypeChecker,
    makeJayStackSymbol: ts.Symbol,
    seen: Set<ts.Symbol> = new Set(),
): boolean {
    if (!isCallExpression(initializer)) return false;
    const rootIdentifier = findRootCallIdentifier(initializer);
    if (!rootIdentifier) return false;

    const rootType = tsTypeChecker.getTypeAtLocation(rootIdentifier);
    if (rootType.symbol === makeJayStackSymbol) return true;

    // Follow an intermediate builder variable's initializer.
    const symbol = tsTypeChecker.getSymbolAtLocation(rootIdentifier);
    if (!symbol || seen.has(symbol)) return false;
    seen.add(symbol);

    const declaration = symbol.valueDeclaration;
    if (declaration && isVariableDeclaration(declaration) && declaration.initializer) {
        return chainRootsAtMakeJayStackComponent(
            declaration.initializer,
            tsTypeChecker,
            makeJayStackSymbol,
            seen,
        );
    }
    return false;
}

function isExportedStatement(statement: ts.Statement) {
    return Boolean(
        (statement as any).modifiers &&
        ((statement as any).modifiers as ts.NodeArray<ts.Modifier>).find(
            (_) => _.kind === SyntaxKind.ExportKeyword,
        ),
    );
}

interface ImportedSymbol {
    module: string;
    namedImport: string;
    symbol?: ts.Symbol;
}
const SYMBOLS: Record<string, ImportedSymbol> = {
    MAKE_JAY_COMPONENT: { module: JAY_COMPONENT, namedImport: MAKE_JAY_COMPONENT },
    MAKE_JAY_STACK_COMPONENT: {
        module: JAY_FULLSTACK_COMPONENTS,
        namedImport: MAKE_JAY_STACK_COMPONENT,
    },
};

function findImportedSymbol(module: string, namedImport: string): ImportedSymbol {
    return Object.values(SYMBOLS).find(
        (importedSymbol) =>
            importedSymbol.module === module && importedSymbol.namedImport == namedImport,
    );
}

function mapImportedSymbols(statements: ts.NodeArray<ts.Statement>, tsTypeChecker: ts.TypeChecker) {
    statements.filter(isImportDeclaration).forEach((importDeclaration) => {
        if (
            isStringLiteral(importDeclaration.moduleSpecifier) &&
            importDeclaration.importClause?.namedBindings
        ) {
            const module = importDeclaration.moduleSpecifier.text;
            if (isNamedImports(importDeclaration.importClause.namedBindings)) {
                importDeclaration.importClause.namedBindings.elements.forEach((namedImport) => {
                    const name = namedImport.name.text;
                    const importedSymbol = findImportedSymbol(module, name);
                    if (importedSymbol)
                        importedSymbol.symbol = tsTypeChecker.getTypeAtLocation(namedImport).symbol;
                });
            }
        }
    });
    return SYMBOLS;
}

export function analyzeExportedTypes(
    filename: string,
    options: ResolveTsConfigOptions = {},
): JayType[] {
    const compilerOptions = loadTSCompilerOptions(options);
    filename = autoAddExtension(filename);
    const program = createProgram([filename], compilerOptions);
    return extractExportedTypes(program, filename);
}

/**
 * Extract Jay types from a source file of an already-built program. Shared by the one-shot
 * {@link analyzeExportedTypes} (fresh `createProgram` per call) and the reusable {@link createTypeAnalyzer}
 * (persistent `LanguageService`), so both produce identical output (DL#225).
 */
export function extractExportedTypes(program: ts.Program, filename: string): JayType[] {
    const sourceFile = program.getSourceFile(filename);
    const tsTypeChecker = program.getTypeChecker();

    const types = [];

    const { MAKE_JAY_COMPONENT, MAKE_JAY_STACK_COMPONENT } = mapImportedSymbols(
        sourceFile.statements,
        tsTypeChecker,
    );

    for (const statement of sourceFile.statements.filter(isExportedStatement)) {
        if (isInterfaceDeclaration(statement)) {
            types.push(getInterfaceJayType(statement, types));
        } else if (isFunctionDeclaration(statement)) {
            const functionType = tsTypeChecker.getTypeAtLocation(statement.type);
            if (functionType.symbol || functionType.aliasSymbol) {
                const typeName = functionType.symbol?.name;
                const functionName = statement?.name.text;
                const aliasName = functionType.aliasSymbol
                    ? functionType.aliasSymbol.name
                    : typeName;
                if (functionName && isOrSubclassOf(functionType, 'JayElement')) {
                    types.push(getElementConstructorType(functionName, aliasName));
                } else if (isOrSubclassOf(functionType, 'JayComponent')) {
                    // function = (props) => ComponentType
                    types.push(getComponentType(tsTypeChecker, functionName, functionType));
                } else types.push(JayUnknown);
            }
        } else if (isTypeAliasDeclaration(statement)) {
            // todo support also EntityName = QualifiedName;
            // todo change to binding resolver explain type to validate the name is actually imported from the right module
            if (
                isTypeReferenceNode(statement.type) &&
                isIdentifier(statement.type.typeName) &&
                statement.type.typeName.text === 'JayElement'
            )
                types.push(new JayElementType(statement.name.text));
        } else if (isVariableStatement(statement)) {
            statement.declarationList.declarations.forEach((declaration) => {
                if (isCallExpression(declaration.initializer) && isIdentifier(declaration.name)) {
                    const name = declaration.name.text;

                    // Check for makeJayComponent(render, fn)
                    const functionType = tsTypeChecker.getTypeAtLocation(
                        declaration.initializer.expression,
                    );
                    if (
                        MAKE_JAY_COMPONENT.symbol &&
                        functionType.symbol === MAKE_JAY_COMPONENT.symbol
                    ) {
                        const callMakeJayComponentSignature = tsTypeChecker.getResolvedSignature(
                            declaration.initializer,
                        );
                        const componentConstructorSignature = callMakeJayComponentSignature
                            .getReturnType()
                            .getCallSignatures();
                        let componentType = componentConstructorSignature[0].getReturnType();

                        types.push(getComponentType(tsTypeChecker, name, componentType));
                        return;
                    }

                    // Check for makeJayStackComponent() builder chains (single-chain or
                    // split across an intermediate builder variable).
                    if (
                        MAKE_JAY_STACK_COMPONENT.symbol &&
                        chainRootsAtMakeJayStackComponent(
                            declaration.initializer,
                            tsTypeChecker,
                            MAKE_JAY_STACK_COMPONENT.symbol,
                        )
                    ) {
                        types.push(new JayComponentType(name, [], true));
                        return;
                    }
                }
            });
        } else types.push(JayUnknown);
    }
    return types;
}

/**
 * A reusable type analyzer (DL#225). Owns a persistent `ts.LanguageService` (one per resolved tsconfig)
 * so `lib.d.ts` + sources stay parsed across calls — the cold `createProgram`-per-call cost is paid once,
 * and re-analysis after an edit is incremental. Created per owner (dev-server session / build run / test),
 * never module-global, so lifetimes are scoped and tests are isolated.
 *
 * Invalidation: `noteFileChanged` bumps the file's LanguageService version (so the service re-reads it and
 * re-checks dependents — catching transitive edits the file's own mtime can't) and a global generation (so
 * the result cache drops). The dev server calls it from its file watcher; the build is one-shot.
 */
export interface TypeAnalyzer {
    analyze(filename: string, options?: ResolveTsConfigOptions): JayType[];
    noteFileChanged(filename: string): void;
    clear(): void;
}

export function createTypeAnalyzer(): TypeAnalyzer {
    interface Service {
        ls: ts.LanguageService;
        roots: Set<string>;
        versions: Map<string, number>;
    }
    const services = new Map<string, Service>(); // key: resolved tsconfig path ('' when none)
    const resultCache = new Map<string, JayType[]>(); // key: `${filename}::${generation}`
    let generation = 0;

    function getService(options: ResolveTsConfigOptions): Service {
        const key = resolveTsConfig(options) ?? '';
        let svc = services.get(key);
        if (!svc) {
            const compilerOptions = loadTSCompilerOptions(options);
            const roots = new Set<string>();
            const versions = new Map<string, number>();
            const host: ts.LanguageServiceHost = {
                getScriptFileNames: () => [...roots],
                getScriptVersion: (f) => String(versions.get(f) ?? 0),
                getScriptSnapshot: (f) => {
                    try {
                        return ScriptSnapshot.fromString(fs.readFileSync(f, 'utf8'));
                    } catch {
                        return undefined;
                    }
                },
                getCurrentDirectory: () => process.cwd(),
                getCompilationSettings: () => compilerOptions,
                getDefaultLibFileName: (o) => getDefaultLibFilePath(o),
                fileExists: sys.fileExists,
                readFile: sys.readFile,
                readDirectory: sys.readDirectory,
                directoryExists: sys.directoryExists,
                getDirectories: sys.getDirectories,
            };
            svc = { ls: createLanguageService(host, createDocumentRegistry()), roots, versions };
            services.set(key, svc);
        }
        return svc;
    }

    return {
        analyze(filename: string, options: ResolveTsConfigOptions = {}): JayType[] {
            filename = autoAddExtension(filename);
            const cacheKey = `${filename}::${generation}`;
            const cached = resultCache.get(cacheKey);
            if (cached) return cached;
            const svc = getService(options);
            if (!svc.roots.has(filename)) {
                svc.roots.add(filename);
                if (!svc.versions.has(filename)) svc.versions.set(filename, 0);
            }
            const program = svc.ls.getProgram();
            const result = program ? extractExportedTypes(program, filename) : [];
            resultCache.set(cacheKey, result);
            return result;
        },
        noteFileChanged(filename: string): void {
            // A removed file (watcher `unlink`, DL#263) cannot be resolved; key it by its own path so
            // the LanguageService re-reads it — getScriptSnapshot then reports it missing.
            const f = anyFormExists(filename) ? autoAddExtension(filename) : filename;
            generation++;
            for (const svc of services.values()) {
                svc.versions.set(f, (svc.versions.get(f) ?? 0) + 1);
            }
        },
        clear(): void {
            services.clear();
            resultCache.clear();
            generation++;
        },
    };
}
