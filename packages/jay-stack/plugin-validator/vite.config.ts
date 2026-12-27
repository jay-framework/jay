import { resolve } from 'path';
import { defineConfig } from 'vite';
import { testSourceResolve } from '../../../dev-environment/test-source-resolve';

export default defineConfig({
    resolve: testSourceResolve(),
    build: {
        minify: false,
        target: 'node20',
        lib: {
            entry: resolve(__dirname, 'lib/index.ts'),
            formats: ['es'],
            fileName: () => 'index.js',
        },
        rollupOptions: {
            external: [
                '@jay-framework/compiler-jay-html',
                '@jay-framework/compiler-shared',
                '@jay-framework/typescript-bridge',
                'chalk',
                'yaml',
                'fs',
                'path',
                'module',
                'typescript',
            ],
        },
    },
});
