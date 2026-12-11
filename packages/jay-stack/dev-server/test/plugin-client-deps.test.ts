import { describe, it, expect } from 'vitest';
import path from 'node:path';
import type { ScannedPlugin } from '@jay-framework/stack-server-runtime';
import { pluginClientDeps } from '../lib/plugin-client-deps';

const fixtures = path.resolve(__dirname, 'plugin-client-deps');

function plugin(packageName: string, pluginDir: string, isLocal = false): [string, ScannedPlugin] {
    return [
        packageName,
        {
            name: packageName,
            pluginPath: path.join(fixtures, pluginDir),
            packageName,
            isLocal,
            manifest: { name: packageName },
            dependencies: [],
        },
    ];
}

describe('pluginClientDeps', () => {
    it('lists <pkg>/client for NPM plugins that export ./client', () => {
        const plugins = new Map([
            plugin('@test/with-client', 'with-client'),
            plugin('@test/without-client', 'without-client'),
            plugin('@test/yaml-in-dist', 'yaml-in-dist/dist'),
        ]);
        expect(pluginClientDeps(plugins)).toEqual([
            '@test/with-client/client',
            '@test/yaml-in-dist/client',
        ]);
    });

    it('skips local plugins', () => {
        const plugins = new Map([plugin('with-client', 'with-client', true)]);
        expect(pluginClientDeps(plugins)).toEqual([]);
    });
});
