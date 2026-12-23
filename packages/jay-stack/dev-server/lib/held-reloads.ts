import path from 'node:path';
import { getLogger } from '@jay-framework/logger';

/** Time after the last added or removed file before acting on it: chokidar's atomic window (DL#251). */
const SETTLE_MS = 100;

type ReloadPages = (routePatterns: string[], triggeredBy: string) => void;

/**
 * Page reloads, held while files are being added or removed (DL#283): a tab reloaded halfway through
 * lands on a 500 or on the old route. Held reloads are sent as one, after the route rescan.
 */
export class HeldReloads {
    private holds = 0;
    private readonly patterns = new Set<string>();
    private readonly triggers = new Set<string>();
    private readonly invalidations = new Set<Promise<void>>();
    private timer?: NodeJS.Timeout;
    private needsRescan = false;

    constructor(
        private readonly sendReload: ReloadPages,
        private readonly rescan: () => Promise<void>,
    ) {}

    /** Sends the reload now, or with the held ones. */
    readonly reload: ReloadPages = (routePatterns, triggeredBy) => {
        if (this.holds === 0) return this.sendReload(routePatterns, triggeredBy);
        routePatterns.forEach((pattern) => this.patterns.add(pattern));
        this.triggers.add(triggeredBy);
    };

    /**
     * A file in the pages folder was added or removed. `invalidation` clears its caches; the held
     * reloads wait for it.
     */
    fileAddedOrRemoved(filePath: string, invalidation: Promise<void>): void {
        this.invalidations.add(invalidation);
        void invalidation.finally(() => this.invalidations.delete(invalidation));
        if (isRouteFile(filePath)) this.needsRescan = true;

        if (this.timer) clearTimeout(this.timer);
        else this.holds++;
        this.timer = setTimeout(() => void this.settle(), SETTLE_MS);
    }

    private async settle(): Promise<void> {
        this.timer = undefined;
        const needsRescan = this.needsRescan;
        this.needsRescan = false;
        try {
            await Promise.all(this.invalidations);
            if (needsRescan) await this.rescan();
        } catch (error) {
            getLogger().error(`[Routes] Rescan failed: ${error}`);
        } finally {
            this.release();
        }
    }

    private release(): void {
        this.holds--;
        // Files changed again meanwhile: their own settle sends everything.
        if (this.holds > 0 || this.triggers.size === 0) return;
        const patterns = [...this.patterns];
        const triggeredBy = [...this.triggers].join(', ');
        this.patterns.clear();
        this.triggers.clear();
        this.sendReload(patterns, triggeredBy);
    }
}

/** The files the route scanner reads: a page exists by its `page.jay-html`, with an optional `page.ts`. */
function isRouteFile(filePath: string): boolean {
    return ['page.jay-html', 'page.ts'].includes(path.basename(filePath));
}
