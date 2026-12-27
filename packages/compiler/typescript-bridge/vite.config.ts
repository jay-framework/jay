import { defineConfig } from 'vite';
import { testSourceResolve } from '../../../dev-environment/test-source-resolve';

export default defineConfig({
    resolve: testSourceResolve(),
    build: {
        lib: {
            entry: 'lib/index.ts',
            name: 'JayTypeScriptBridge',
            fileName: 'index',
            formats: ['es'],
        },
        rollupOptions: {
            external: ['typescript', 'module'],
        },
    },
    define: {
        global: 'globalThis',
    },
});
