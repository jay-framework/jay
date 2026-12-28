import { resolve } from 'path';
import { defineConfig } from 'vite';

/** The browser build of the permissions library: one file with its dependencies inside (DL#291 §10). */
export default defineConfig({
    build: {
        minify: false,
        target: 'es2020',
        emptyOutDir: false,
        lib: {
            entry: { permissions: resolve(__dirname, 'lib/permissions-entry.ts') },
            formats: ['es'],
        },
    },
});
