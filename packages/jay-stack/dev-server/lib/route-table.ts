import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import type { Router, RequestHandler } from 'express-serve-static-core';
import {
    routeToExpressRoute,
    type JayRoute,
    type JayRoutes,
} from '@jay-framework/stack-route-scanner';
import { getLogger } from '@jay-framework/logger';
import type { DevServerRoute } from './dev-server';

/** One scan of the pages folder and the plugins. */
export interface RouteScan {
    /** Project and plugin routes, in priority order. */
    routes: JayRoutes;
    /** Reserved error pages (DL#218), by status token. */
    errorRoutes: Map<string, JayRoute>;
}

export interface RouteTableOptions {
    pagesRootFolder: string;
    scan: () => Promise<RouteScan>;
    toDevServerRoute: (route: JayRoute) => DevServerRoute;
    /** Reloads the open pages served by the given route patterns. */
    reloadPages: (routePatterns: string[], triggeredBy: string) => void;
}

/**
 * The dev server's live routes (DL#283). A rescan refills `routes` and `errorRoutes` in place: the
 * service, the page router, the error renderer and the reload lookup all hold a reference to them.
 */
export class RouteTable {
    readonly routes: DevServerRoute[];
    readonly errorRoutes: Map<string, JayRoute>;
    private readonly listeners: (() => void)[] = [];
    private running?: Promise<void>;
    private queued?: Promise<void>;

    constructor(
        initial: RouteScan,
        private readonly options: RouteTableOptions,
    ) {
        this.routes = initial.routes.map(options.toDevServerRoute);
        this.errorRoutes = new Map(initial.errorRoutes);
    }

    /** Page routes and error pages: everything a changed file can belong to. */
    allRoutes(): JayRoute[] {
        return [...this.routes.map((route) => route.fsRoute), ...this.errorRoutes.values()];
    }

    onChanged(listener: () => void): void {
        this.listeners.push(listener);
    }

    /**
     * Serialized: a call during a running rescan runs once more after it, so the caller always gets
     * a scan that started after its call, and an older scan never overwrites a newer one.
     */
    rescan(): Promise<void> {
        if (!this.running) {
            this.running = this.scanAndRefill().finally(() => (this.running = undefined));
            return this.running;
        }
        this.queued ??= this.running
            .catch(() => {}) // reported to the caller of the failed rescan
            .then(() => {
                this.queued = undefined;
                return this.rescan();
            });
        return this.queued;
    }

    private async scanAndRefill(): Promise<void> {
        const scan = await this.options.scan();
        // No await below: nobody sees a half-filled table.
        const errorPatterns = this.refillErrorRoutes(scan.errorRoutes);
        const pagesBefore = this.projectPagePatterns();
        const routesChanged = this.refillRoutes(scan.routes);
        try {
            // Listeners first: the page router is rebuilt before any tab reloads.
            if (routesChanged) this.listeners.forEach((listener) => listener());
        } finally {
            // Every project page, from before and after: a new page may take over a URL another route
            // served, and a removed page's tab knows only the removed pattern.
            const pagePatterns = routesChanged
                ? [...pagesBefore, ...this.projectPagePatterns()]
                : [];
            const patterns = [...new Set([...pagePatterns, ...errorPatterns])];
            if (patterns.length > 0) this.options.reloadPages(patterns, 'route rescan');
        }
    }

    /** Keeps the entries that did not change. Returns whether any did. */
    private refillRoutes(scanned: JayRoutes): boolean {
        const before = [...this.routes];
        const after = scanned.map(
            (route) =>
                before.find((entry) => isDeepStrictEqual(entry.fsRoute, route)) ??
                this.options.toDevServerRoute(route),
        );
        const added = after.filter((entry) => !before.includes(entry));
        const removed = before.filter((entry) => !after.includes(entry));
        if (added.length === 0 && removed.length === 0) return false;

        this.routes.splice(0, this.routes.length, ...after);
        logRoutes('Added', added);
        logRoutes('Removed', removed);
        return true;
    }

    /** Returns the patterns of the error pages that were added, changed or removed. */
    private refillErrorRoutes(scanned: Map<string, JayRoute>): string[] {
        const before = new Map(this.errorRoutes);
        this.errorRoutes.clear();
        scanned.forEach((route, token) => this.errorRoutes.set(token, route));
        return [...new Map([...before, ...scanned])]
            .filter(([token]) => !isDeepStrictEqual(before.get(token), scanned.get(token)))
            .map(([, route]) => routeToExpressRoute(route));
    }

    private projectPagePatterns(): string[] {
        const pagesFolder = this.options.pagesRootFolder + path.sep;
        return this.routes
            .filter((entry) => entry.fsRoute.jayHtmlPath.startsWith(pagesFolder))
            .map((entry) => entry.path);
    }
}

function logRoutes(what: string, routes: DevServerRoute[]): void {
    if (routes.length === 0) return;
    getLogger().info(`[Routes] ${what}: ${routes.map((route) => route.path).join(', ')}`);
}

/**
 * Serves the live page routes in table order (DL#283), rebuilding its router when they change. It
 * keeps one place in the app, ahead of the 404 catch-all (DL#218).
 */
export function livePageRouter(
    createRouter: () => Router,
    routes: DevServerRoute[],
    service: { onRoutesChanged(listener: () => void): void },
): RequestHandler {
    const build = () => {
        const router = createRouter();
        routes.forEach((route) => router.get(route.path, route.handler));
        return router;
    };
    let router = build();
    service.onRoutesChanged(() => (router = build()));
    return (req, res, next) => router(req, res, next);
}
