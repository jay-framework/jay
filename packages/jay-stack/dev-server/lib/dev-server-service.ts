/**
 * Dev Server Service — public API for design board applications, CLI, and plugins (DL#128, DL#130).
 *
 * Encapsulates route listing, param discovery, and freeze management.
 * Returned from mkDevServer and registered as a Jay service so plugin
 * components and actions can inject it via `.withServices(DEV_SERVER_SERVICE)`.
 */

import type { ViteDevServer } from 'vite';
import { createJayService } from '@jay-framework/fullstack-component';
import type { JayRollupConfig } from '@jay-framework/rollup-plugin';
import type { FreezeStore } from './freeze';
import type { DevServerRoute } from './dev-server';
import { getLogger } from '@jay-framework/logger';
import { runLoadParams } from '@jay-framework/stack-server-runtime';
import { loadPageParts } from '@jay-framework/stack-server-build';
import type { DevExtensions, DevMiddleware, DevUpgradeHandler } from './dev-extensions';

/**
 * Service marker for DevServerService.
 * Use with `.withServices(DEV_SERVER_SERVICE)` in actions and components.
 */
export const DEV_SERVER_SERVICE = createJayService<DevServerService>('DevServerService');

export interface RouteInfo {
    path: string;
    jayHtmlPath: string;
    compPath: string;
    /** Dev-server tooling route — consumers like AIditor may filter from page pickers. */
    devOnly?: boolean;
}

export type DevServerRouteRegistrar = (routes: DevServerRoute[]) => void;

export class DevServerService {
    constructor(
        private routes: DevServerRoute[],
        private vite: ViteDevServer,
        private pagesBase: string,
        private projectBase: string,
        private jayRollupConfig: JayRollupConfig,
        private _freezeStore?: FreezeStore,
        private rescanRoutes?: () => Promise<DevServerRoute[]>,
        private extensions?: DevExtensions,
    ) {}

    private routeRegistrar?: DevServerRouteRegistrar;

    get freezeStore(): FreezeStore | undefined {
        return this._freezeStore;
    }

    /** Register new route handlers with Express (or another HTTP layer). */
    attachRouteRegistrar(registrar: DevServerRouteRegistrar): void {
        this.routeRegistrar = registrar;
    }

    /**
     * Rescan the pages directory for new routes and register any that were
     * added since dev-server startup (e.g. after AIditor Add Page).
     */
    async refreshRoutes(): Promise<RouteInfo[]> {
        if (!this.rescanRoutes) {
            return this.listRoutes();
        }
        const added = await this.rescanRoutes();
        if (added.length > 0 && this.routeRegistrar) {
            this.routeRegistrar(added);
            getLogger().info(
                `[Routes] Registered ${added.length} new route(s): ${added.map((r) => r.fsRoute.rawRoute).join(', ')}`,
            );
        }
        return this.listRoutes();
    }

    /**
     * Dev-only (DL#251): add a middleware that runs before every Vite middleware and the dev base
     * guard, after Vite's request checks (`#` → 400, disallowed Host → 403). It sees the raw
     * `req.url` (base included) and must end the response or call `next()`. Returns unregister.
     */
    addMiddleware(handler: DevMiddleware): () => void {
        return this.requireExtensions().addMiddleware(handler);
    }

    /**
     * Dev-only (DL#251): handle WebSocket/HTTP upgrades whose pathname starts with `pathPrefix`
     * (must start and end with `/`; longest prefix wins; must not cover the HMR socket at the
     * base). The Host is checked first; `Origin` policy is the handler's. Returns unregister.
     * Throws when the dev server was created without `options.httpServer`.
     */
    addUpgradeHandler(pathPrefix: string, handler: DevUpgradeHandler): () => void {
        return this.requireExtensions().addUpgradeHandler(pathPrefix, handler);
    }

    private requireExtensions(): DevExtensions {
        if (!this.extensions)
            throw new Error('Dev extension hooks are not available on this server');
        return this.extensions;
    }

    /** List all page routes in the project (includes dev-only plugin routes). */
    listRoutes(): RouteInfo[] {
        return this.routes.map((r) => ({
            path: r.path,
            jayHtmlPath: r.fsRoute.jayHtmlPath,
            compPath: r.fsRoute.compPath,
            ...(r.fsRoute.devOnly && { devOnly: true }),
        }));
    }

    /**
     * Run loadParams for a route, yielding param batches as an async generator.
     * Loads all page parts (page component + keyed headless components) and
     * calls loadParams on each one that defines it.
     */
    async *loadRouteParams(routePath: string): AsyncGenerator<Record<string, string>[]> {
        const matched = this.routes.find((r) => r.path === routePath);
        if (!matched) {
            getLogger().error(`[loadRouteParams] Route [${routePath}] not found`);
            throw new Error(`Route "${routePath}" not found`);
        }

        const loaded = await loadPageParts(
            this.vite,
            matched.fsRoute,
            this.pagesBase,
            this.projectBase,
            this.jayRollupConfig,
        );

        if (!loaded.val) {
            return;
        }

        yield* runLoadParams(loaded.val.parts);
    }
}
