/**
 * Keeps page renders and cache invalidations apart (DL#287). An invalidation deletes the pre-rendered
 * files and server element modules a render is still reading — the render then fails with ENOENT and
 * the page falls back to client rendering. An invalidation waits for in-flight renders to finish, and
 * renders that start meanwhile wait for the invalidation.
 *
 * Gate only top-level request handlers: a render that waited for an invalidation from inside another
 * render would deadlock, since the invalidation waits for the outer render.
 */
export class RenderGate {
    private renders = 0;
    private drained: Array<() => void> = [];
    private invalidations: Promise<void> = Promise.resolve();

    async render<T>(renderPage: () => Promise<T>): Promise<T> {
        await this.invalidations;
        this.renders++;
        try {
            return await renderPage();
        } finally {
            this.renders--;
            if (this.renders === 0) this.drained.splice(0).forEach((resolve) => resolve());
        }
    }

    invalidate<T>(invalidateCaches: () => Promise<T>): Promise<T> {
        const run = this.invalidations.then(async () => {
            if (this.renders > 0) await new Promise<void>((resolve) => this.drained.push(resolve));
            return invalidateCaches();
        });
        this.invalidations = run.then(
            () => undefined,
            () => undefined,
        );
        return run;
    }
}
