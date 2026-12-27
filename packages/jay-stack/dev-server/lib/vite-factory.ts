/**
 * Vite Factory
 *
 * Single source of truth for creating Vite servers.
 * Used by both the dev-server and CLI commands.
 */

import { createServer, ViteDevServer } from 'vite';
import { jayStackCompiler, JayRollupConfig } from '@jay-framework/compiler-jay-stack';
import path from 'node:path';
import type { Server } from 'node:http';
import { WORKBENCH_DIR } from './workbench';

/**
 * Runtime packages that must have a single instance in the browser. Deduped on resolution and
 * pre-bundled at startup so Vite never discovers them mid-session (DL#266).
 */
export const JAY_RUNTIME_SINGLETONS = [
    '@jay-framework/runtime',
    '@jay-framework/reactive',
    '@jay-framework/component',
    '@jay-framework/fullstack-component',
    '@jay-framework/stack-client-runtime',
    '@jay-framework/runtime-automation',
    '@jay-framework/view-state-merge',
    '@jay-framework/json-patch',
];

/**
 * Monorepo tests run with `JAY_TEST_FROM_SOURCE=1` resolve `@jay-framework/*` to `lib/` sources
 * (dev-environment/test-source-resolve.ts). That alias reaches this inner server through the
 * environment, so browser and SSR code it serves comes from sources too. Unset outside those tests.
 */
function testSourceAlias(): Array<{ find: RegExp; replacement: string }> {
    const serialized = process.env.JAY_SOURCE_ALIAS;
    if (!serialized) return [];
    return (JSON.parse(serialized) as Array<[string, string]>).map(([find, replacement]) => ({
        find: new RegExp(find),
        replacement,
    }));
}

export interface CreateViteServerOptions {
    /** Project root directory */
    projectRoot: string;
    /** Root directory for pages (defaults to projectRoot) */
    pagesRoot?: string;
    /** Base URL path for public assets */
    base?: string;
    /** Jay Stack compiler config (optional, will use defaults if not provided) */
    jayRollupConfig?: JayRollupConfig;
    /** Log level (defaults to 'info' for dev-server, 'warn' for CLI) */
    logLevel?: 'info' | 'warn' | 'error' | 'silent';
    /** Whether to clear screen on rebuild */
    clearScreen?: boolean;
    /** HTTP server for HMR WebSocket (avoids default port 24678 collision) */
    httpServer?: Server;
    /**
     * Hosts Vite's dev-server host-check accepts, beyond localhost (DL#220). A list of hosts (Vite
     * host-suffix syntax, e.g. `.example.dev`), or `true` to disable the check entirely. Pre-resolved
     * by stack-cli (`.jay` devServer.allowedHosts + `JAY_DEV_SERVER_ALLOWED_HOSTS`, DL#240).
     * `undefined` → Vite's localhost-only default.
     */
    allowedHosts?: string[] | true;
    /**
     * Extra bare specifiers to pre-bundle at startup, beyond JAY_RUNTIME_SINGLETONS (plugin client
     * entries). A dep first discovered mid-session makes Vite re-optimize and full-reload (DL#266).
     */
    optimizeDepsInclude?: string[];
}

/**
 * Creates a Vite server configured for Jay Stack.
 *
 * This is the single source of truth for Vite configuration.
 * Both dev-server and CLI use this function.
 */
export async function createViteServer(options: CreateViteServerOptions): Promise<ViteDevServer> {
    const {
        projectRoot,
        pagesRoot = projectRoot,
        base,
        jayRollupConfig = { tsConfigFilePath: path.join(projectRoot, 'tsconfig.json') },
        logLevel = 'info',
        clearScreen = true,
        httpServer,
        allowedHosts,
        optimizeDepsInclude = [],
    } = options;

    // `allowedHosts` arrives pre-resolved from stack-cli (`.jay` devServer.allowedHosts +
    // its JAY_DEV_SERVER_ALLOWED_HOSTS env override, DL#240).
    const resolvedAllowedHosts = allowedHosts;

    const vite = await createServer({
        // Don't start HTTP server - we use middleware mode
        server: {
            middlewareMode: true,
            hmr: httpServer ? { server: httpServer } : undefined,
            watch: { ignored: ['**/build/**', `**/${WORKBENCH_DIR}/**`] },
            // Omit the key entirely when unset so Vite keeps its localhost-only default (DL#220).
            ...(resolvedAllowedHosts !== undefined && { allowedHosts: resolvedAllowedHosts }),
        },
        // Use Jay Stack compiler for .jay-html and other custom transforms
        plugins: [
            ...jayStackCompiler(jayRollupConfig),
            {
                name: 'jay-stack-hmr',
                // Jay reloads pages for these files itself. `hotUpdate`, unlike `handleHotUpdate`, also
                // runs for added and removed files, which Vite would answer by reloading every tab
                // (DL#283). Modules of other files stay: ones that failed to resolve an added file.
                hotUpdate({ type, file, modules }) {
                    if (
                        file.endsWith('.jay-html') ||
                        file.endsWith('.jay-contract') ||
                        file.endsWith('page.ts')
                    ) {
                        // Vite drops the file's cached modules before this hook on `update` only.
                        if (type !== 'update') this.environment.moduleGraph.onFileChange(file);
                        return modules.filter((module) => module.file !== file);
                    }
                },
            },
        ],
        // Custom app type (no default middleware)
        appType: 'custom',
        // Base URL path
        base,
        // Root directory for module resolution
        root: pagesRoot,
        // Pre-bundled deps live with the project. Vite's default is the nearest package.json above
        // `root` — the same for a real project, but shared by every package.json-less project below
        // one package (test fixtures), where concurrent servers would wipe each other's deps (DL#266).
        cacheDir: path.join(projectRoot, 'node_modules', '.vite'),
        // Force singleton resolution for all runtime packages.
        // Without this, pre-bundled deps (in .vite/deps/) inline their own copy
        // of these packages, while plugin client bundles (served as raw ESM via /@fs/)
        // resolve to a separate instance → duplicate createJayContext() → runtime crash.
        resolve: {
            dedupe: JAY_RUNTIME_SINGLETONS,
            alias: testSourceAlias(),
        },
        // SSR configuration
        ssr: {
            // Mark jay-framework packages as external so Vite uses Node's require
            // This ensures all packages share the same module instances (Symbol identity)
            external: ['@jay-framework/stack-server-runtime', '@jay-framework/fullstack-component'],
        },
        // Disable automatic entry point discovery for pre-bundling —
        // we run in middleware mode with no HTML files, so Vite can't auto-detect entries.
        // Explicitly include singleton packages so Vite pre-bundles them as separate entries.
        // Without this, stack-client-runtime inlines its own copy of component/reactive/runtime
        // into the .vite/deps/ chunk, while plugin client bundles import the raw ESM copy → duplicates.
        // Plugin client entries are included too: anything Vite discovers after startup triggers a
        // re-optimize and a full page reload (DL#266).
        optimizeDeps: {
            entries: [],
            include: [...JAY_RUNTIME_SINGLETONS, ...optimizeDepsInclude],
            // Every dep is known up front, so don't hold requests until the static-import crawl
            // ends; with holding on, the first request on a second server in the same process
            // could wait on an optimize run that never commits (DL#266).
            holdUntilCrawlEnd: false,
        },
        // Logging
        logLevel,
        clearScreen,
    });

    return vite;
}

/**
 * Creates a minimal Vite server for CLI usage.
 *
 * This is a convenience wrapper around createViteServer with CLI-appropriate defaults.
 * Disables dependency optimization and ignores the build/ folder to avoid errors
 * from stale build artifacts (e.g., build/debug/client-entry/ referencing build/pre-rendered/).
 */
export async function createViteForCli(options: {
    projectRoot: string;
    tsConfigFilePath?: string;
}): Promise<ViteDevServer> {
    const { projectRoot, tsConfigFilePath = path.join(projectRoot, 'tsconfig.json') } = options;

    const vite = await createServer({
        server: {
            middlewareMode: true,
            watch: {
                ignored: ['**/build/**'],
            },
        },
        plugins: [...jayStackCompiler({ tsConfigFilePath })],
        appType: 'custom',
        root: projectRoot,
        ssr: {
            external: ['@jay-framework/stack-server-runtime', '@jay-framework/fullstack-component'],
        },
        // Disable dependency optimization — CLI only uses SSR, no browser bundles.
        // `noDiscovery` with no `include` is what turns the optimizer off; with it on, this instance
        // shares node_modules/.vite with a running dev server and wipes its pre-bundled deps (→ 504s).
        optimizeDeps: {
            noDiscovery: true,
        },
        logLevel: 'warn',
        clearScreen: false,
    });

    return vite;
}
