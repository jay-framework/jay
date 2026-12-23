import type { ViteDevServer, HotPayload } from 'vite';
import { getLogger } from '@jay-framework/logger';

/**
 * Describes a hot payload that reloads the browser page, or returns undefined for any other payload.
 *
 * `callers` are the function names that sent the payload — Vite's own reloads (dep re-optimization,
 * an HMR update with no accepting boundary, tsconfig change) carry no other hint of their cause.
 */
export function describePageReload(payload: HotPayload, callers: string[]): string | undefined {
    let what: string;
    if (payload.type === 'full-reload') {
        what = `full-reload path=${payload.path ?? '*'}`;
        if (payload.triggeredBy) what += ` triggeredBy=${payload.triggeredBy}`;
    } else if (payload.type === 'custom' && payload.event === 'jay:page-reload') {
        const { routePatterns, triggeredBy } = (payload.data ?? {}) as {
            routePatterns?: string[];
            triggeredBy?: string;
        };
        what = `jay:page-reload routePatterns=${routePatterns?.join(',')}`;
        if (triggeredBy) what += ` triggeredBy=${triggeredBy}`;
    } else {
        return undefined;
    }
    return `[HotReload] ${what} (sent by ${callers.length ? callers.join(' < ') : 'unknown'})`;
}

/** Function names from a stack trace, innermost first, skipping the `send` wrapper frames. */
export function callerNames(stack: string | undefined, max = 4): string[] {
    if (!stack) return [];
    const names: string[] = [];
    for (const line of stack.split('\n').slice(1)) {
        const match = /^\s*at (?:async )?([^\s(]+) \(/.exec(line);
        if (!match) continue;
        const name = match[1];
        if (name.endsWith('.send') || name === 'send') continue;
        names.push(name);
        if (names.length >= max) break;
    }
    return names;
}

/**
 * Logs every page reload sent to the browser, by Jay or by Vite.
 * The client environment's hot channel is `vite.ws` itself, so wrapping its `send` sees them all.
 */
export function logPageReloads(vite: ViteDevServer): void {
    const send = vite.ws.send.bind(vite.ws) as (...args: unknown[]) => void;
    vite.ws.send = ((...args: unknown[]) => {
        const payload: HotPayload | undefined =
            typeof args[0] === 'string'
                ? { type: 'custom', event: args[0], data: args[1] }
                : (args[0] as HotPayload);
        const message = payload && describePageReload(payload, callerNames(new Error().stack));
        if (message) getLogger().important(message);
        send(...args);
    }) as ViteDevServer['ws']['send'];
}
