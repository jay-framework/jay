/**
 * Page Freeze — Design Log #127
 *
 * Captures a page's ViewState at a point in time and serves it as a
 * static SSR snapshot. Enables designers to create multiple frozen
 * views of a page in different states for side-by-side comparison.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ensureWorkbenchDir, isSinglePathSegment, WORKBENCH_DIR } from './workbench';

const FREEZES = 'freezes';

export interface FreezeEntry {
    id: string;
    name?: string;
    /** The concrete URL path (e.g., /products/kitan) */
    route: string;
    /** The route pattern (e.g., /products/kitan{/:category}) */
    routePattern?: string;
    viewState: object;
    createdAt: string;
}

/** Stores freezes in `<projectRoot>/.jay-workbench/freezes/`, which is committed to git (DL#281). */
export class FreezeStore {
    private readonly dir: string;

    constructor(private readonly projectRoot: string) {
        this.dir = path.resolve(projectRoot, WORKBENCH_DIR, FREEZES);
    }

    async save(route: string, viewState: object, routePattern?: string): Promise<FreezeEntry> {
        const entry: FreezeEntry = {
            id: randomUUID().slice(0, 8),
            route,
            ...(routePattern && { routePattern }),
            viewState,
            createdAt: new Date().toISOString(),
        };
        await this.write(entry);
        return entry;
    }

    async get(id: string): Promise<FreezeEntry | undefined> {
        if (!isSinglePathSegment(id)) return undefined;
        try {
            const content = await fs.readFile(path.join(this.dir, `${id}.json`), 'utf-8');
            return JSON.parse(content) as FreezeEntry;
        } catch {
            return undefined;
        }
    }

    async list(route?: string): Promise<FreezeEntry[]> {
        try {
            const files = await fs.readdir(this.dir);
            const entries: FreezeEntry[] = [];
            for (const file of files) {
                if (!file.endsWith('.json')) continue;
                try {
                    const content = await fs.readFile(path.join(this.dir, file), 'utf-8');
                    const entry = JSON.parse(content) as FreezeEntry;
                    if (!route || entry.routePattern === route || entry.route === route) {
                        entries.push(entry);
                    }
                } catch {
                    // Skip corrupted files
                }
            }
            return entries.sort(
                (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
            );
        } catch {
            return [];
        }
    }

    async rename(id: string, name: string): Promise<boolean> {
        const entry = await this.get(id);
        if (!entry) return false;
        entry.name = name;
        await this.write(entry);
        return true;
    }

    async delete(id: string): Promise<boolean> {
        if (!isSinglePathSegment(id)) return false;
        try {
            await fs.unlink(path.join(this.dir, `${id}.json`));
            return true;
        } catch {
            return false;
        }
    }

    /** Writes to a temp file first, so an interrupted write never leaves a broken freeze. */
    private async write(entry: FreezeEntry): Promise<void> {
        const dir = await ensureWorkbenchDir(this.projectRoot, FREEZES);
        const tempFile = path.join(dir, `${entry.id}.${randomUUID().slice(0, 8)}.tmp`);
        await fs.writeFile(tempFile, JSON.stringify(entry, null, 2), 'utf-8');
        await fs.rename(tempFile, path.join(dir, `${entry.id}.json`));
    }
}
