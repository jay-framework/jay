import fs from 'node:fs';
import path from 'node:path';
import type { ScannedPlugin } from '@jay-framework/stack-server-runtime';

/**
 * `<pkg>/client` for each scanned NPM plugin whose package.json exports `./client` — the bare
 * specifiers page scripts import for headless components and plugin client init (DL#266).
 * Local plugins are served as source and are skipped.
 */
export function pluginClientDeps(plugins: Map<string, ScannedPlugin>): string[] {
    const deps: string[] = [];
    for (const plugin of plugins.values()) {
        if (plugin.isLocal) continue;
        const exports = findPackageJson(plugin.pluginPath, plugin.packageName)?.exports;
        if (exports && typeof exports === 'object' && './client' in exports)
            deps.push(`${plugin.packageName}/client`);
    }
    return deps;
}

/** plugin.yaml may sit below the package root, so walk up to the package.json naming the package. */
function findPackageJson(fromDir: string, packageName: string): { exports?: unknown } | undefined {
    for (let dir = fromDir; ; dir = path.dirname(dir)) {
        const file = path.join(dir, 'package.json');
        if (fs.existsSync(file)) {
            const pkg = JSON.parse(fs.readFileSync(file, 'utf-8'));
            if (pkg.name === packageName) return pkg;
        }
        if (path.dirname(dir) === dir) return undefined;
    }
}
