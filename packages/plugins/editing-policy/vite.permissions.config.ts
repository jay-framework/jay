import { resolve } from 'path';
import { defineConfig, Plugin, transformWithEsbuild } from 'vite';

/**
 * `build.minify` keeps the whitespace of a library's ES build, a quarter of this file (DL#293). This runs on
 * the finished bundle: after `renderChunk`, Vite's own esbuild step would print the whitespace again.
 */
const minifyAll: Plugin = {
    name: 'minify-all',
    async generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) {
            if (chunk.type !== 'chunk') continue;
            const { code } = await transformWithEsbuild(chunk.code, chunk.fileName, {
                minify: true,
                target: 'es2020',
                sourcemap: false,
            });
            chunk.code = code;
        }
    },
};

/** The browser build of the permissions library: one file with its dependencies inside (DL#291 §10). */
export default defineConfig({
    plugins: [minifyAll],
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
