import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Connect } from 'vite';
import { getLogger } from '@jay-framework/logger';

/** A dev-only middleware that runs before Vite and every jay route (DL#276). */
export type DevMiddleware = (
    req: IncomingMessage,
    res: ServerResponse,
    next: (err?: unknown) => void,
) => void;

/** A dev-only handler for upgrades on a claimed path prefix (DL#276). */
export type DevUpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;

export type Unregister = () => void;

export interface DevServerHooks {
    addMiddleware(handler: DevMiddleware): Unregister;
    addUpgradeHandler(pathPrefix: string, handler: DevUpgradeHandler): Unregister;
}

export interface DevServerHooksOptions {
    /** Vite's Connect instance — the app the CLI mounts with `app.use(server)`. */
    middlewares: Connect.Server;
    httpServer?: Server;
    /** The exact pathname Vite's HMR listener answers (the base, with jay's config). */
    hmrPath: string;
}

interface UpgradeRegistration {
    prefix: string;
    handler: DevUpgradeHandler;
}

/**
 * Installs one dispatcher at the head of Vite's Connect stack and one `upgrade` listener next to
 * Vite's. Unregistering only edits the dispatchers' own lists, never the stack or the listeners.
 */
export function createDevServerHooks(options: DevServerHooksOptions): DevServerHooks {
    const middlewares = installMiddlewareDispatcher(options.middlewares);
    const upgrades = options.httpServer ? installUpgradeDispatcher(options.httpServer) : undefined;
    const hmrPathWithSlash = withOneTrailingSlash(options.hmrPath);

    return {
        addMiddleware(handler) {
            return addToList(middlewares, handler);
        },
        addUpgradeHandler(pathPrefix, handler) {
            if (!upgrades) {
                throw new Error(
                    "upgrade hooks need the dev server's httpServer — pass `httpServer` to mkDevServer",
                );
            }
            const prefix = withOneTrailingSlash(pathPrefix);
            if (hmrPathWithSlash.startsWith(prefix)) {
                throw new Error(
                    `addUpgradeHandler: prefix "${pathPrefix}" would capture the dev server's HMR path "${options.hmrPath}" — the prefix must not be the HMR path or a parent of it (a path under it, like "${hmrPathWithSlash}x/", is fine)`,
                );
            }
            return addToList(upgrades, { prefix, handler });
        },
    };
}

/** Normalises a path to exactly one trailing slash (`/_x`, `/_x//` → `/_x/`; `/` stays `/`). */
export function withOneTrailingSlash(urlPath: string): string {
    return urlPath.replace(/\/+$/, '') + '/';
}

function addToList<T>(list: T[], item: T): Unregister {
    list.push(item);
    return () => {
        const index = list.indexOf(item);
        if (index >= 0) list.splice(index, 1);
    };
}

function installMiddlewareDispatcher(connect: Connect.Server): DevMiddleware[] {
    const handlers: DevMiddleware[] = [];
    const dispatch = (req: IncomingMessage, res: ServerResponse, next: () => void) =>
        runMiddlewares([...handlers], req, res, (err) =>
            err ? answerMiddlewareError(err, res) : next(),
        );
    // Vite installs its own middlewares inside createServer, so `use` would run after them.
    connect.stack.unshift({ route: '', handle: dispatch as Connect.NextHandleFunction });
    return handlers;
}

function runMiddlewares(
    handlers: DevMiddleware[],
    req: IncomingMessage,
    res: ServerResponse,
    done: (err?: unknown) => void,
): void {
    const [current, ...rest] = handlers;
    if (!current) return done();
    // Once a middleware passes on, the request belongs to the rest of the chain: a second next()
    // is ignored, and a later throw is only logged — answering 500 would race whoever handles it.
    let passedOn = false;
    const next = (err?: unknown) => {
        if (passedOn) return;
        passedOn = true;
        if (err) done(err);
        else runMiddlewares(rest, req, res, done);
    };
    try {
        current(req, res, next);
    } catch (error) {
        if (passedOn) getLogger().error(`[DevServer] Dev middleware threw after next(): ${error}`);
        else next(error);
    }
}

/**
 * Answers a hook failure here: in middleware mode Vite's error middleware only logs the error and
 * calls `next()`, so passing it on would turn it into a 404 from the page router.
 */
function answerMiddlewareError(error: unknown, res: ServerResponse): void {
    getLogger().error(`[DevServer] Dev middleware failed: ${error}`);
    if (!res.headersSent) res.statusCode = 500;
    res.end();
}

function installUpgradeDispatcher(httpServer: Server): UpgradeRegistration[] {
    const registrations: UpgradeRegistration[] = [];
    httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        const claimed = findLongestClaim(registrations, pathnameOf(req));
        // Unclaimed upgrades are left untouched for Vite's HMR listener.
        if (claimed) runUpgradeHandler(claimed, req, socket, head);
    });
    return registrations;
}

function findLongestClaim(
    registrations: UpgradeRegistration[],
    pathname: string,
): UpgradeRegistration | undefined {
    const pathWithSlash = withOneTrailingSlash(pathname);
    return registrations
        .filter((registration) => pathWithSlash.startsWith(registration.prefix))
        .reduce<UpgradeRegistration | undefined>(
            (longest, registration) =>
                !longest || registration.prefix.length > longest.prefix.length
                    ? registration
                    : longest,
            undefined,
        );
}

function runUpgradeHandler(
    registration: UpgradeRegistration,
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
): void {
    try {
        registration.handler(req, socket, head);
    } catch (error) {
        getLogger().error(
            `[DevServer] Upgrade handler for "${registration.prefix}" threw: ${error}`,
        );
        socket.destroy();
    }
}

function pathnameOf(req: IncomingMessage): string {
    return new URL(req.url ?? '/', 'http://dev.local').pathname;
}
