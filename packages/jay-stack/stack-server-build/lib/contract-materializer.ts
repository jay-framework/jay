/**
 * Contract Materializer
 *
 * Materializes dynamic contracts to disk for agent discovery.
 * Also creates an index file listing both static and dynamic contracts.
 *
 * @see Design Log #80 - Materializing Dynamic Contracts for Agentic Page Generation
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import YAML from 'yaml';
import type {
    DynamicContractGenerator,
    GeneratedContractYaml,
} from '@jay-framework/fullstack-component';
import {
    type DynamicContractConfig,
    normalizeActionEntry,
    pluginStylePaths,
    prettifyDocument,
} from '@jay-framework/compiler-shared';
import { createRequire } from 'module';
import { type ScannedPlugin, scanPlugins } from '@jay-framework/stack-server-runtime';
import type { ViteSSRLoader } from '@jay-framework/stack-server-runtime';
import { getLogger } from '@jay-framework/logger';
import { loadActionMetadata, resolveActionMetadataPath } from './action-metadata';
import { buildDesignSystemIndex, pluginIndexKey, renderAddMenu } from './design-system-index';

const require = createRequire(import.meta.url);

// ============================================================================
// Types
// ============================================================================

/** Action metadata entry in plugins-index.yaml */
export interface ActionIndexEntry {
    name: string;
    description: string;
    /** Path to the .jay-action file (relative to project root) */
    path: string;
}

/** Contract entry within a plugin in plugins-index.yaml */
export interface PluginContractEntry {
    name: string;
    description?: string;
    type: 'static' | 'dynamic';
    path: string;
    metadata?: Record<string, unknown>;
}

/** Service entry in plugins-index.yaml (DL#125) */
export interface ServiceIndexEntry {
    name: string;
    marker: string;
    description?: string;
    doc?: string;
}

/** Context entry in plugins-index.yaml (DL#125) */
export interface ContextIndexEntry {
    name: string;
    marker: string;
    description?: string;
    doc?: string;
}

/** Route entry in plugins-index.yaml (DL#130) */
export interface RouteIndexEntry {
    path: string;
    description?: string;
}

/** CLI command entry in plugins-index.yaml (DL#142) */
export interface CommandIndexEntry {
    name: string;
    description?: string;
}

/** Entry for plugins-index.yaml (Design Log #85) */
export interface PluginsIndexEntry {
    name: string;
    path: string;
    contracts: PluginContractEntry[];
    /** Actions with .jay-action metadata (exposed to AI agents) */
    actions?: ActionIndexEntry[];
    /** Server-side services provided by this plugin (DL#125) */
    services?: ServiceIndexEntry[];
    /** Client-side contexts provided by this plugin (DL#125) */
    contexts?: ContextIndexEntry[];
    /** Plugin-provided routes (DL#130) */
    routes?: RouteIndexEntry[];
    /** CLI commands (DL#142) */
    commands?: CommandIndexEntry[];
    /** Page-wide plugin stylesheets, project-relative (DL#238). Preview hosts link these before
     *  the CSS of any component of this plugin. */
    styles?: string[];
}

export interface PluginsIndex {
    plugins: PluginsIndexEntry[];
    /** DL#204 — pointer to the sibling design-system index (region/template catalog). */
    designSystemIndex?: string;
}

export interface MaterializeContractsOptions {
    projectRoot: string;
    outputDir?: string; // defaults to agent-kit/materialized-contracts
    force?: boolean;
    dynamicOnly?: boolean;
    pluginFilter?: string;
    verbose?: boolean;
    /** Optional Vite server for TypeScript support */
    viteServer?: ViteSSRLoader;
}

export interface MaterializeResult {
    pluginsIndex: PluginsIndex;
    staticCount: number;
    dynamicCount: number;
    outputDir: string;
}

// Note: PluginInfo is now ScannedPlugin from ./plugin-scanner

// ============================================================================
// Dynamic Contract Execution
// ============================================================================

/**
 * Executes a single dynamic contract generator with injected services
 */
async function executeDynamicGenerator(
    plugin: ScannedPlugin,
    config: DynamicContractConfig,
    projectRoot: string,
    services: Map<symbol, unknown>,
    verbose: boolean,
    viteServer?: ViteSSRLoader,
): Promise<GeneratedContractYaml[]> {
    const { pluginPath, name: pluginName, isLocal, packageName } = plugin;

    // Validate generator is specified
    if (!config.generator) {
        throw new Error(
            `Plugin "${pluginName}" has dynamic_contracts entry but no generator specified`,
        );
    }

    // Determine if generator is a file path or an export name
    // File paths start with './' or '/' or contain file extension
    const isFilePath =
        config.generator.startsWith('./') ||
        config.generator.startsWith('/') ||
        config.generator.includes('.ts') ||
        config.generator.includes('.js');

    let generator: DynamicContractGenerator;

    if (isFilePath) {
        // Generator is a file path - resolve and import the file
        let generatorPath: string;
        if (!isLocal) {
            try {
                generatorPath = require.resolve(`${packageName}/${config.generator}`, {
                    paths: [projectRoot],
                });
            } catch {
                generatorPath = path.join(pluginPath, config.generator);
            }
        } else {
            generatorPath = path.join(pluginPath, config.generator);
        }

        // Add extension if needed
        if (!fs.existsSync(generatorPath)) {
            const withTs = generatorPath + '.ts';
            const withJs = generatorPath + '.js';
            if (fs.existsSync(withTs)) {
                generatorPath = withTs;
            } else if (fs.existsSync(withJs)) {
                generatorPath = withJs;
            }
        }

        if (!fs.existsSync(generatorPath)) {
            throw new Error(
                `Generator file not found for plugin "${pluginName}": ${config.generator}`,
            );
        }

        if (verbose) {
            getLogger().info(`   Loading generator from file: ${generatorPath}`);
        }

        let generatorModule: Record<string, any>;
        if (viteServer) {
            generatorModule = await viteServer.ssrLoadModule(generatorPath);
        } else {
            generatorModule = await import(generatorPath);
        }

        generator = generatorModule.generator || generatorModule.default;
    } else {
        // Generator is an export name - import from package's main bundle
        if (verbose) {
            getLogger().info(
                `   Loading generator export: ${config.generator} from ${packageName}`,
            );
        }

        let pluginModule: Record<string, any>;
        if (viteServer) {
            pluginModule = await viteServer.ssrLoadModule(packageName);
        } else {
            pluginModule = await import(packageName);
        }

        generator = pluginModule[config.generator];

        if (!generator) {
            throw new Error(
                `Generator "${config.generator}" not exported from plugin "${pluginName}". ` +
                    `Ensure it's exported from the package's index.ts`,
            );
        }
    }

    if (!generator || typeof generator.generate !== 'function') {
        throw new Error(
            `Generator "${config.generator}" for plugin "${pluginName}" must have a 'generate' function. ` +
                `Use makeContractGenerator() to create valid generators.`,
        );
    }

    // Resolve required services
    const resolvedServices: unknown[] = [];
    for (const marker of generator.services) {
        const service = services.get(marker as symbol);
        if (!service) {
            const markerName = (marker as symbol).description ?? 'unknown';
            throw new Error(
                `Service "${markerName}" required by ${pluginName} generator not found. ` +
                    `Ensure it's registered in init.ts`,
            );
        }
        resolvedServices.push(service);
    }

    // Execute generator
    if (verbose) {
        getLogger().info(`   Executing generator...`);
    }

    return await generator.generate(...resolvedServices);
}

// ============================================================================
// Contract Resolution
// ============================================================================

/**
 * Resolves the path to a static contract file
 */
function resolveStaticContractPath(
    plugin: ScannedPlugin,
    contractSpec: string,
    projectRoot: string,
): string {
    const { pluginPath, isLocal, packageName } = plugin;

    if (!isLocal) {
        // For npm packages, try to resolve through package.json exports
        try {
            return require.resolve(`${packageName}/${contractSpec}`, {
                paths: [projectRoot],
            });
        } catch {
            // Fallback to common locations
            const possiblePaths = [
                path.join(pluginPath, 'dist', contractSpec),
                path.join(pluginPath, 'lib', contractSpec),
                path.join(pluginPath, contractSpec),
            ];
            const found = possiblePaths.find((p) => fs.existsSync(p));
            return found || possiblePaths[0];
        }
    } else {
        // For local plugins, resolve relative to plugin directory
        return path.join(pluginPath, contractSpec);
    }
}

/**
 * Resolves the path to a .jay-action file.
 * For NPM packages, uses require.resolve (package exports).
 * For local plugins, resolves relative to plugin directory.
 */
function resolveActionFilePath(
    actionPath: string,
    packageName: string,
    pluginPath: string,
    isLocal: boolean,
    projectRoot: string,
): string | null {
    if (!isLocal && !actionPath.startsWith('.')) {
        // NPM package: resolve via package exports
        try {
            return require.resolve(`${packageName}/${actionPath}`, {
                paths: [projectRoot],
            });
        } catch {
            // Fallback to common locations
            const possiblePaths = [
                path.join(pluginPath, 'dist', actionPath),
                path.join(pluginPath, 'lib', actionPath),
                path.join(pluginPath, actionPath),
            ];
            const found = possiblePaths.find((p) => fs.existsSync(p));
            return found || null;
        }
    }

    // Local plugin or relative path
    const resolved = resolveActionMetadataPath(actionPath, pluginPath);
    return fs.existsSync(resolved) ? resolved : null;
}

// ============================================================================
// Utilities
// ============================================================================

function toKebabCase(str: string): string {
    return str
        .replace(/([A-Z])/g, '-$1')
        .toLowerCase()
        .replace(/^-/, '');
}

/** DL#204 — local-component root for the design-system index. Reads `.jay` (devServer.componentsBase), defaults to `./src/components`. */
function readComponentsBase(projectRoot: string): string {
    try {
        const parsed = YAML.parse(fs.readFileSync(path.join(projectRoot, '.jay'), 'utf-8'));
        const base = parsed?.devServer?.componentsBase;
        if (typeof base === 'string' && base.length > 0) return base;
    } catch {
        // no .jay / unreadable — fall through to default
    }
    return './src/components';
}

// ============================================================================
// Main Materialization Function
// ============================================================================

/**
 * Materializes all contracts (static references + dynamic generated) to disk.
 *
 * @param options - Materialization options
 * @param services - Map of service markers to service instances (from init.ts)
 */
export async function materializeContracts(
    options: MaterializeContractsOptions,
    services: Map<symbol, unknown> = new Map(),
): Promise<MaterializeResult> {
    const {
        projectRoot,
        outputDir = path.join(projectRoot, 'agent-kit', 'materialized-contracts'),
        dynamicOnly = false,
        pluginFilter,
        verbose = false,
        viteServer,
    } = options;

    /** Per-plugin data for plugins-index.yaml (Design Log #85) */
    const pluginsIndexMap = new Map<string, Omit<PluginsIndexEntry, 'name'>>();
    let staticCount = 0;
    let dynamicCount = 0;

    // Scan for plugins using shared scanner
    if (verbose) {
        getLogger().info('Scanning for plugins...');
    }
    const plugins = await scanPlugins({
        projectRoot,
        verbose,
        includeDevDeps: true, // Include dev deps for contract discovery
    });

    if (verbose) {
        getLogger().info(`Found ${plugins.size} plugin(s)`);
    }

    for (const [pluginKey, plugin] of plugins) {
        // Filter to specific plugin if requested
        if (pluginFilter && plugin.name !== pluginFilter && pluginKey !== pluginFilter) continue;

        if (verbose) {
            getLogger().info(`\n📦 Processing plugin: ${plugin.name}`);
        }

        const { manifest } = plugin;
        const indexKey = pluginIndexKey(pluginKey, plugin);

        // Ensure plugin entry exists in plugins index
        const pluginRelPath = path.relative(projectRoot, plugin.pluginPath);
        if (!pluginsIndexMap.has(indexKey)) {
            const entry: Omit<PluginsIndexEntry, 'name'> = {
                path: './' + pluginRelPath.replace(/\\/g, '/'),
                contracts: [],
                actions: [],
            };
            // Add services from plugin.yaml (DL#125)
            if (manifest.services?.length) {
                entry.services = manifest.services.map((s) => {
                    const docPath = s.doc
                        ? './' + path.relative(projectRoot, path.resolve(plugin.pluginPath, s.doc))
                        : undefined;
                    return {
                        name: s.name,
                        marker: s.marker,
                        ...(s.description && { description: s.description }),
                        ...(docPath && { doc: docPath }),
                    };
                });
            }
            // Add contexts from plugin.yaml (DL#125)
            if (manifest.contexts?.length) {
                entry.contexts = manifest.contexts.map((c) => {
                    const docPath = c.doc
                        ? './' + path.relative(projectRoot, path.resolve(plugin.pluginPath, c.doc))
                        : undefined;
                    return {
                        name: c.name,
                        marker: c.marker,
                        ...(c.description && { description: c.description }),
                        ...(docPath && { doc: docPath }),
                    };
                });
            }
            // Add routes from plugin.yaml (DL#130)
            if (manifest.routes?.length) {
                entry.routes = manifest.routes.map((r) => ({
                    path: r.path,
                    ...(r.description && { description: r.description }),
                }));
            }
            // Add CLI commands from plugin.yaml (DL#142)
            if (manifest.commands?.length) {
                entry.commands = manifest.commands.map((c) => {
                    let description: string | undefined;
                    if (c.command) {
                        try {
                            const cmdPath = path.resolve(plugin.pluginPath, c.command);
                            const cmdContent = fs.readFileSync(cmdPath, 'utf-8');
                            const parsed = YAML.parse(cmdContent);
                            description = parsed?.description;
                        } catch {
                            /* skip */
                        }
                    }
                    return {
                        name: c.name,
                        ...(description && { description }),
                    };
                });
            }
            addPluginStyles(entry, plugin, projectRoot);
            pluginsIndexMap.set(indexKey, entry);
        }

        // Add static contracts to index
        if (!dynamicOnly && manifest.contracts) {
            for (const contract of manifest.contracts) {
                const contractPath = resolveStaticContractPath(
                    plugin,
                    contract.contract,
                    projectRoot,
                );

                // Make path relative to project root for portability
                const relativePath = path.relative(projectRoot, contractPath);
                // Description: prefer plugin.yaml, fall back to contract file
                let description = contract.description;
                if (!description) {
                    try {
                        const contractContent = fs.readFileSync(contractPath, 'utf-8');
                        const parsed = YAML.parse(contractContent);
                        if (parsed?.description && typeof parsed.description === 'string') {
                            description = parsed.description;
                        }
                    } catch {
                        // Contract file may not be readable — skip description
                    }
                }

                pluginsIndexMap.get(indexKey)!.contracts.push({
                    name: contract.name,
                    ...(description && { description }),
                    type: 'static',
                    path: './' + relativePath,
                });
                staticCount++;

                if (verbose) {
                    getLogger().info(`   📄 Static: ${contract.name}`);
                }
            }
        }

        // Materialize dynamic contracts
        if (manifest.dynamic_contracts) {
            // Normalize to array
            const dynamicConfigs = Array.isArray(manifest.dynamic_contracts)
                ? manifest.dynamic_contracts
                : [manifest.dynamic_contracts];

            // Create plugin output directory
            const pluginOutputDir = path.join(outputDir, plugin.name.replace(/[@/]/g, '_'));
            fs.mkdirSync(pluginOutputDir, { recursive: true });

            for (const config of dynamicConfigs) {
                if (verbose) {
                    getLogger().info(`   ⚡ Dynamic contracts (prefix: ${config.prefix})`);
                }

                try {
                    const generatedContracts = await executeDynamicGenerator(
                        plugin,
                        config,
                        projectRoot,
                        services,
                        verbose,
                        viteServer,
                    );

                    const prefix = config.prefix;

                    // Validate: multiple contracts require names
                    if (generatedContracts.length > 1) {
                        const missing = generatedContracts.filter((c) => !c.name);
                        if (missing.length > 0) {
                            getLogger().error(
                                `   ❌ Dynamic contract generator for "${prefix}" returned ${generatedContracts.length} contracts but ${missing.length} are missing a name. ` +
                                    `Names are required when a generator returns multiple contracts.`,
                            );
                            continue;
                        }
                    }

                    for (const generated of generatedContracts) {
                        const kebabName = generated.name ? toKebabCase(generated.name) : null;
                        const fullName = kebabName ? `${prefix}/${kebabName}` : prefix;
                        const fileName = kebabName
                            ? `${prefix}-${kebabName}.jay-contract`
                            : `${prefix}.jay-contract`;
                        const filePath = path.join(pluginOutputDir, fileName);

                        // Write the contract file
                        fs.writeFileSync(filePath, generated.yaml, 'utf-8');

                        // Make path relative to project root
                        const relativePath = path.relative(projectRoot, filePath);

                        // Try to extract description from the generated YAML
                        let dynDescription: string | undefined;
                        try {
                            const parsedYaml = YAML.parse(generated.yaml);
                            if (
                                parsedYaml?.description &&
                                typeof parsedYaml.description === 'string'
                            ) {
                                dynDescription = parsedYaml.description;
                            }
                        } catch {
                            /* skip */
                        }

                        const contractEntry: PluginContractEntry = {
                            name: fullName,
                            ...(dynDescription && { description: dynDescription }),
                            type: 'dynamic',
                            path: './' + relativePath,
                            ...(generated.metadata && { metadata: generated.metadata }),
                        };
                        pluginsIndexMap.get(indexKey)!.contracts.push(contractEntry);
                        dynamicCount++;

                        if (verbose) {
                            getLogger().info(`   ⚡ Materialized: ${fullName}`);
                        }
                    }
                } catch (error) {
                    getLogger().error(
                        `   ❌ Failed to materialize dynamic contracts for ${plugin.name} (${config.prefix}): ${error}`,
                    );
                    // Continue with other generators
                }
            }
        }

        // Collect action metadata from .jay-action files (Design Log #92)
        if (manifest.actions && Array.isArray(manifest.actions)) {
            for (const entry of manifest.actions) {
                const { name: actionName, action: actionPath } = normalizeActionEntry(entry);
                if (!actionPath) continue; // No .jay-action file — skip

                const metadataFilePath = resolveActionFilePath(
                    actionPath,
                    plugin.packageName,
                    plugin.pluginPath,
                    plugin.isLocal,
                    projectRoot,
                );
                if (!metadataFilePath) continue;
                const metadata = loadActionMetadata(metadataFilePath);
                if (!metadata) continue;

                const actionRelPath = path.relative(projectRoot, metadataFilePath);
                const pluginEntry = pluginsIndexMap.get(indexKey)!;
                if (!pluginEntry.actions) pluginEntry.actions = [];
                pluginEntry.actions.push({
                    name: metadata.name,
                    description: metadata.description,
                    path: './' + actionRelPath.replace(/\\/g, '/'),
                });

                if (verbose) {
                    getLogger().info(`   🔧 Action: ${metadata.name} (${actionPath})`);
                }
            }
        }
    }

    // Write plugins-index.yaml (single index file — Design Log #85)
    const pluginsIndex: PluginsIndex = {
        plugins: Array.from(pluginsIndexMap.entries()).map(([name, data]) => ({
            name,
            path: data.path,
            contracts: data.contracts,
            ...(data.actions && data.actions.length > 0 && { actions: data.actions }),
            ...(data.services?.length && { services: data.services }),
            ...(data.contexts?.length && { contexts: data.contexts }),
            ...(data.routes?.length && { routes: data.routes }),
            ...(data.commands?.length && { commands: data.commands }),
            ...(data.styles && { styles: data.styles }),
        })),
    };

    // DL#204 — build the design-system (region/template) catalog from the same scan, plus a local
    // `src/components` scan that plugins-index does not cover. Link it from plugins-index and emit a
    // human/agent "add-menu" doc beside it.
    const designSystem = buildDesignSystemIndex({
        projectRoot,
        componentsBase: readComponentsBase(projectRoot),
        plugins,
        resolvePluginContractPath: (plugin, spec) =>
            resolveStaticContractPath(plugin, spec, projectRoot),
    });
    pluginsIndex.designSystemIndex = './design-system-index.yaml';

    fs.mkdirSync(outputDir, { recursive: true });
    // Write plugins-index.yaml to agent-kit/ root (parent of materialized-contracts/)
    const agentKitDir = path.dirname(outputDir);
    const pluginsIndexPath = path.join(agentKitDir, 'plugins-index.yaml');
    fs.writeFileSync(
        pluginsIndexPath,
        await prettifyDocument(YAML.stringify(pluginsIndex), 'yaml'),
        'utf-8',
    );

    const designSystemIndexPath = path.join(agentKitDir, 'design-system-index.yaml');
    fs.writeFileSync(
        designSystemIndexPath,
        await prettifyDocument(YAML.stringify(designSystem), 'yaml'),
        'utf-8',
    );
    const addMenuPath = path.join(agentKitDir, 'design-system.md');
    fs.writeFileSync(
        addMenuPath,
        await prettifyDocument(renderAddMenu(designSystem), 'markdown'),
        'utf-8',
    );

    if (verbose) {
        getLogger().info(`\n✅ Plugins index written to: ${pluginsIndexPath}`);
        getLogger().info(`✅ Design-system index written to: ${designSystemIndexPath}`);
        getLogger().info(`✅ Design-system add-menu written to: ${addMenuPath}`);
    }

    return {
        pluginsIndex,
        staticCount,
        dynamicCount,
        outputDir,
    };
}

/**
 * Lists contracts without writing files (for --list mode)
 */
export async function listContracts(options: MaterializeContractsOptions): Promise<PluginsIndex> {
    const { projectRoot, dynamicOnly = false, pluginFilter } = options;

    const pluginsMap = new Map<string, Omit<PluginsIndexEntry, 'name'>>();

    // Scan for plugins using shared scanner
    const plugins = await scanPlugins({
        projectRoot,
        includeDevDeps: true,
    });

    for (const [pluginKey, plugin] of plugins) {
        if (pluginFilter && plugin.name !== pluginFilter && pluginKey !== pluginFilter) continue;

        const { manifest } = plugin;
        const indexKey = pluginIndexKey(pluginKey, plugin);
        const pluginRelPath = path.relative(projectRoot, plugin.pluginPath);
        if (!pluginsMap.has(indexKey)) {
            const entry: Omit<PluginsIndexEntry, 'name'> = {
                path: './' + pluginRelPath.replace(/\\/g, '/'),
                contracts: [],
            };
            if (manifest.services?.length) {
                entry.services = manifest.services.map((s) => {
                    const docPath = s.doc
                        ? './' + path.relative(projectRoot, path.resolve(plugin.pluginPath, s.doc))
                        : undefined;
                    return {
                        name: s.name,
                        marker: s.marker,
                        ...(s.description && { description: s.description }),
                        ...(docPath && { doc: docPath }),
                    };
                });
            }
            if (manifest.contexts?.length) {
                entry.contexts = manifest.contexts.map((c) => {
                    const docPath = c.doc
                        ? './' + path.relative(projectRoot, path.resolve(plugin.pluginPath, c.doc))
                        : undefined;
                    return {
                        name: c.name,
                        marker: c.marker,
                        ...(c.description && { description: c.description }),
                        ...(docPath && { doc: docPath }),
                    };
                });
            }
            if (manifest.routes?.length) {
                entry.routes = manifest.routes.map((r) => ({
                    path: r.path,
                    ...(r.description && { description: r.description }),
                }));
            }
            if (manifest.commands?.length) {
                entry.commands = manifest.commands.map((c) => {
                    let description: string | undefined;
                    if (c.command) {
                        try {
                            const cmdPath = path.resolve(plugin.pluginPath, c.command);
                            const cmdContent = fs.readFileSync(cmdPath, 'utf-8');
                            const parsed = YAML.parse(cmdContent);
                            description = parsed?.description;
                        } catch {
                            /* skip */
                        }
                    }
                    return {
                        name: c.name,
                        ...(description && { description }),
                    };
                });
            }
            addPluginStyles(entry, plugin, projectRoot);
            pluginsMap.set(indexKey, entry);
        }

        // Add static contracts
        if (!dynamicOnly && manifest.contracts) {
            for (const contract of manifest.contracts) {
                const contractPath = resolveStaticContractPath(
                    plugin,
                    contract.contract,
                    projectRoot,
                );

                const relativePath = path.relative(projectRoot, contractPath);

                // Description: prefer plugin.yaml, fall back to contract file
                let listDescription = contract.description;
                if (!listDescription) {
                    try {
                        const contractContent = fs.readFileSync(contractPath, 'utf-8');
                        const parsed = YAML.parse(contractContent);
                        if (parsed?.description && typeof parsed.description === 'string') {
                            listDescription = parsed.description;
                        }
                    } catch {
                        /* skip */
                    }
                }

                pluginsMap.get(indexKey)!.contracts.push({
                    name: contract.name,
                    ...(listDescription && { description: listDescription }),
                    type: 'static',
                    path: './' + relativePath,
                });
            }
        }

        // Note: For listing, we don't execute dynamic generators
        // (they may require services that aren't available)
        // Just indicate that dynamic contracts exist
        if (manifest.dynamic_contracts) {
            // Normalize to array
            const dynamicConfigs = Array.isArray(manifest.dynamic_contracts)
                ? manifest.dynamic_contracts
                : [manifest.dynamic_contracts];

            for (const config of dynamicConfigs) {
                pluginsMap.get(indexKey)!.contracts.push({
                    name: `${config.prefix}/*`,
                    type: 'dynamic',
                    path: '(run materialization to generate)',
                });
            }
        }
    }

    return {
        plugins: Array.from(pluginsMap.entries()).map(([name, data]) => ({
            name,
            path: data.path,
            contracts: data.contracts,
            ...(data.services?.length && { services: data.services }),
            ...(data.contexts?.length && { contexts: data.contexts }),
            ...(data.routes?.length && { routes: data.routes }),
            ...(data.commands?.length && { commands: data.commands }),
            ...(data.styles && { styles: data.styles }),
        })),
    };
}

function addPluginStyles(
    entry: Omit<PluginsIndexEntry, 'name'>,
    plugin: ScannedPlugin,
    projectRoot: string,
): void {
    const styles = pluginStylePaths(
        plugin.pluginPath,
        plugin.manifest,
        plugin.isLocal ? undefined : plugin.packageName,
    ).map((stylePath) => path.relative(projectRoot, stylePath).replace(/\\/g, '/'));
    if (styles.length > 0) entry.styles = styles;
}
