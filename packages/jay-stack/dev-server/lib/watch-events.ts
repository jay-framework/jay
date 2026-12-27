import fs from 'node:fs';

/**
 * Filters repeated watcher events for a file that has not changed since the last one (DL#287). A
 * single write can be reported more than once — chokidar re-reports a file inside its 100ms atomic
 * window, and on a loaded machine the copies arrive apart — and each copy would invalidate caches and
 * reload pages again. The file's size and mtime (or its absence) identify what an event saw.
 *
 * Each listener keeps its own filter: every listener receives every event.
 */
export function changedSinceLastEvent(): (filePath: string) => boolean {
    const lastSeen = new Map<string, string>();
    return (filePath) => {
        const seen = fileSignature(filePath);
        if (lastSeen.get(filePath) === seen) return false;
        lastSeen.set(filePath, seen);
        return true;
    };
}

function fileSignature(filePath: string): string {
    try {
        const stat = fs.statSync(filePath);
        return `${stat.mtimeMs}:${stat.size}`;
    } catch {
        return 'missing';
    }
}
