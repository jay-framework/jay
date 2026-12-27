import { resolve } from 'path';
import { defineConfig } from 'vitest/config';
import { testSourceResolve } from '../../../dev-environment/test-source-resolve';

export default defineConfig({
    resolve: testSourceResolve(),
    build: {
        minify: false,
        target: 'es2020',
        ssr: resolve(__dirname, 'lib/index.ts'),
        lib: {
            entry: resolve(__dirname, 'lib/index.ts'),
            name: 'jayStackRuntime',
            fileName: 'index',
            formats: ['es'],
        },
        commonjsOptions: {
            transformMixedEsModules: true,
        },
        rollupOptions: {
            external: [
                '@jay-framework/view-state-merge',
                '@jay-framework/compiler-jay-stack',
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
                '@jay-framework/compiler-shared',
                '@jay-framework/compiler-jay-html',
                'vite',
                '@jay-framework/rollup-plugin',
                '@jay-framework/vite-plugin',
            ],
        },
    },
    test: {
        globals: true,
        // Tests start dev servers and browsers in hooks; under a loaded machine (yarn test runs
        // packages in parallel) that takes longer than vitest's 10s default.
        hookTimeout: 30000,
        // A page's first visit compiles it; on a 4-core CI runner that alone can exceed 5s.
        testTimeout: 15000,
        globalSetup: resolve(__dirname, 'test/global-teardown.ts'),
    },
});
