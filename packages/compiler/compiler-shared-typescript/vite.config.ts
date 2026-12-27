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
            name: 'jayCompilerSharedTypescript',
            fileName: 'index',
            formats: ['es'],
        },
        rollupOptions: {
            external: [
                '@jay-framework/compiler-shared',
                '@jay-framework/typescript-bridge',
                'typescript',
            ],
        },
    },
    test: {
        globals: true,
    },
});
