import { resolve } from 'path';
import { defineConfig } from 'vitest/config';
import { testSourceResolve } from '../../../dev-environment/test-source-resolve';

export default defineConfig({
    resolve: testSourceResolve(),
    build: {
        minify: false,
        target: 'es2020',
        lib: {
            entry: resolve(__dirname, 'lib/index.ts'),
            name: 'jayRuntimeAI',
            fileName: 'index',
            formats: ['es'],
        },
        rollupOptions: {
            external: ['@jay-framework/view-state-merge', '@jay-framework/runtime'],
        },
    },
    test: {
        globals: true,
        environment: 'jsdom',
        setupFiles: '@jay-framework/dev-environment/library/vitest.setup.ts',
    },
});
