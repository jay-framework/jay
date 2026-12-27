import { resolve } from 'path';
import { defineConfig } from 'vitest/config';
import { makeCliRunnable } from './scripts/make-cli-runnable';
import { testSourceResolve } from '../../../dev-environment/test-source-resolve';

export default defineConfig({
    resolve: testSourceResolve(),
    build: {
        minify: false,
        target: 'es2020',
        ssr: resolve(__dirname, 'lib/index.ts'),
        lib: {
            entry: resolve(__dirname, 'lib/index.ts'),
            name: '@jay-framework/jay-stack-cli',
            fileName: 'index',
            formats: ['es'],
        },
        rollupOptions: {
            external: [
                '@jay-framework/plugin-validator',
                '@jay-framework/compiler-inline-composition',
                /^node:/,
                '@jay-framework/component',
                '@jay-framework/json-patch',
                '@jay-framework/logger',
                '@jay-framework/reactive',
                '@jay-framework/runtime',
                '@jay-framework/fullstack-component',
                '@jay-framework/stack-route-scanner',
                '@jay-framework/stack-client-runtime',
                '@jay-framework/stack-server-runtime',
                '@jay-framework/stack-server-build',
                'vite',
                '@jay-framework/rollup-plugin',
                '@jay-framework/vite-plugin',
                '@jay-framework/dev-server',
                '@jay-framework/compiler-shared',
                '@jay-framework/compiler-shared-typescript',
                '@jay-framework/typescript-bridge',
                '@jay-framework/compiler',
                '@jay-framework/compiler-jay-html',
                '@jay-framework/compiler-analyze-exported-types',
                '@jay-framework/compiler-jay-stack',
                '@jay-framework/production-server',
                '@jay-framework/production-build',
                'express',
                'get-port',
            ],
            output: {
                banner: '#!/usr/bin/env node',
                format: 'es',
            },
        },
    },
    plugins: [
        {
            name: 'runnable-cli',
            closeBundle: () => makeCliRunnable(),
        },
    ],
    test: {
        globals: true,
    },
});
