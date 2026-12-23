import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** Saved design state, committed to git; never part of a production build (DL#281). */
export const WORKBENCH_DIR = '.jay-workbench';

const SUPPORT_FILES: Record<string, string> = {
    'README.md': `# .jay-workbench

Saved design state, such as page freezes (\`freezes/\`). Jay's dev server and editor tools manage this folder.

- **Commit it.** The files are made by hand and can't be regenerated. This is not build output.
- **It can contain private data.** A freeze stores everything the page was showing, which can include a
  logged-in member's details or form input. Git history keeps a freeze after it is deleted, so check
  new files before committing them.
- On a merge conflict, keep one whole file.
`,
    '.gitattributes': '*.json merge=binary\n',
    '.gitignore': '*.tmp\n',
};

/** True when `name` can't reach outside the folder it is joined to. */
export function isSinglePathSegment(name: string): boolean {
    return name !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name);
}

/** Creates the folder and its missing support files; returns the absolute subfolder path. */
export async function ensureWorkbenchDir(projectRoot: string, name: string): Promise<string> {
    if (!isSinglePathSegment(name))
        throw new Error(
            `Invalid ${WORKBENCH_DIR} subfolder name "${name}": use a single folder name`,
        );
    const root = path.resolve(projectRoot, WORKBENCH_DIR);
    const dir = path.join(root, name);
    await fs.mkdir(dir, { recursive: true });
    for (const [file, content] of Object.entries(SUPPORT_FILES))
        await writeIfMissing(path.join(root, file), content);
    return dir;
}

async function writeIfMissing(file: string, content: string): Promise<void> {
    try {
        await fs.writeFile(file, content, { encoding: 'utf-8', flag: 'wx' });
    } catch (error: any) {
        if (error.code !== 'EEXIST') throw error;
    }
}
