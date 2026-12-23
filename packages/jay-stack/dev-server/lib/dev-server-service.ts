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
import type {
    DevMiddleware,
    DevServerHooks,
    DevUpgradeHandler,
    Unregister,
} from './dev-server-hooks';
import { listPageVariants, type PageVariantInfo } from './page-variants';
import { ensureWorkbenchDir } from './workbench';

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
    /**
     * Page variants beside `jayHtmlPath` (DL#278): `page.<name>.jay-html` files sharing this route's
     * page.ts and contract. Preview one at `path?_jay_page_variant=<name>` (`PAGE_VARIANT_QUERY_PARAM`).
     * Omitted when there are none and for plugin routes.
     */
    pageVariants?: PageVariantInfo[];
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
        private hooks?: DevServerHooks,
    ) {}

    /**
     * Dev only (DL#276). Runs before Vite's middlewares and every jay route; call `next()` to pass.
     * `req.url` is the raw URL (the base is not stripped yet). Returns an unregister function.
     */
    addMiddleware(handler: DevMiddleware): Unregister {
        return this.requireHooks().addMiddleware(handler);
    }

    /**
     * Dev only (DL#276). Claims upgrades whose URL path starts with `pathPrefix`, ahead of Vite HMR
     * (longest prefix wins). Throws if the prefix would capture the HMR path. Returns an unregister function.
     */
    addUpgradeHandler(pathPrefix: string, handler: DevUpgradeHandler): Unregister {
        return this.requireHooks().addUpgradeHandler(pathPrefix, handler);
    }

    private requireHooks(): DevServerHooks {
        if (!this.hooks)
            throw new Error(
                '[DevServer] This DevServerService was constructed without dev server hooks; ' +
                    'addMiddleware/addUpgradeHandler are only available on the service created by mkDevServer.',
            );
        return this.hooks;
    }

    private routeRegistrar?: DevServerRouteRegistrar;

    get freezeStore(): FreezeStore | undefined {
        return this._freezeStore;
    }

    /**
     * Creates `<project root>/.jay-workbench/<name>/` if missing and returns its absolute path (DL#281).
     * For editor tools that save design state; the folder is committed to git, next to the freezes.
     * `name` is a single folder name.
     */
    ensureWorkbenchDir(name: string): Promise<string> {
        return ensureWorkbenchDir(this.projectBase, name);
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
     * List all page routes in the project (includes dev-only plugin routes). Page variants are read from
     * disk on every call, so a variant written after startup is listed without a restart (DL#278).
     */
    listRoutes(): RouteInfo[] {
        return this.routes.map((r) => {
            const pageVariants = listPageVariants(r.fsRoute.jayHtmlPath, this.pagesBase);
            return {
                path: r.path,
                jayHtmlPath: r.fsRoute.jayHtmlPath,
                compPath: r.fsRoute.compPath,
                ...(r.fsRoute.devOnly && { devOnly: true }),
                ...(pageVariants.length > 0 && { pageVariants }),
            };
        });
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
