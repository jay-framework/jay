import { resolve } from 'path';
import { defineConfig } from 'vitest/config';
import { testSourceResolve } from '../../../dev-environment/test-source-resolve';

export default defineConfig({
    resolve: testSourceResolve(),
    build: {
        minify: false,
        target: 'es2020',
        lib: {
            entry: {
                index: resolve(__dirname, 'lib/index.ts'),
                tracing: resolve(__dirname, 'lib/reactive-with-tracing.ts'),
            },
            name: 'jayReactive',
            // fileName: 'index',
            formats: ['es'],
        },
    },
    test: {
        globals: true,
        setupFiles: '@jay-framework/dev-environment/library/vitest.setup.ts',
    },
});
