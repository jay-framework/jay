/**
 * A copy of Vite's dev host rule (DL#263). Vite's `isHostAllowed` is internal (vite 6.4.4,
 * `isHostAllowedWithoutCache`), but jay's dev extensions run ahead of Vite's own host check, so they
 * apply the same rule first — no extension sees a request Vite would refuse (DNS rebinding).
 * Guarded by `dev-extensions.test.ts`, which compares every answer with a bare Vite server;
 * re-check on every Vite bump.
 */

import net from 'node:net';

const fileOrExtensionProtocol = /^(?:file|.+-extension):/i;

export type DevAllowedHosts = string[] | true;

/** `true` when `host` (a `Host` header value) is allowed; a missing or empty host is refused. */
export function isDevHostAllowed(
    host: string | undefined,
    allowedHosts: DevAllowedHosts,
    additionalAllowedHosts: string[] = [],
): boolean {
    if (!host) return false;
    if (allowedHosts === true) return true;
    if (fileOrExtensionProtocol.test(host)) return true;

    const trimmedHost = host.trim();
    if (trimmedHost[0] === '[') {
        const ipv6End = trimmedHost.indexOf(']');
        return ipv6End >= 0 && net.isIP(trimmedHost.slice(1, ipv6End)) === 6;
    }
    const colonPos = trimmedHost.indexOf(':');
    const hostname = colonPos === -1 ? trimmedHost : trimmedHost.slice(0, colonPos);
    if (net.isIP(hostname) === 4) return true;
    if (hostname === 'localhost' || hostname.endsWith('.localhost')) return true;
    if (additionalAllowedHosts.includes(hostname)) return true;
    return allowedHosts.some(
        (allowed) =>
            allowed === hostname ||
            (allowed[0] === '.' && (allowed.slice(1) === hostname || hostname.endsWith(allowed))),
    );
}
