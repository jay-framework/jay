import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * True when the author ships `<projectRoot>/public/<name>` (DL#256). Generated site files
 * (`robots.txt`, `llms.txt`) are written only when this is false. The rule is decided from the
 * project's `public/` — never from the build output, which may hold a previous build's generated
 * file — so the full build and the incremental `rebuild` agree.
 */
export async function isAuthoredPublicFile(projectRoot: string, name: string): Promise<boolean> {
    try {
        await fs.access(path.join(projectRoot, 'public', name));
        return true;
    } catch {
        return false;
    }
}
