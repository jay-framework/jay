import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureWorkbenchDir } from '../lib/workbench';

const tempDirs: string[] = [];

function emptyProject(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jay-workbench-'));
    tempDirs.push(root);
    return root;
}

describe('ensureWorkbenchDir (DL#281)', () => {
    afterAll(() => tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

    it('creates the subfolder and the support files, and returns the absolute path', async () => {
        const root = emptyProject();
        const dir = await ensureWorkbenchDir(path.relative(process.cwd(), root), 'boards');

        expect(dir).toEqual(path.join(root, '.jay-workbench', 'boards'));
        expect(fs.readdirSync(path.join(root, '.jay-workbench')).sort()).toEqual([
            '.gitattributes',
            '.gitignore',
            'README.md',
            'boards',
        ]);
    });

    it('keeps existing support files and restores missing ones', async () => {
        const root = emptyProject();
        const workbench = path.join(root, '.jay-workbench');
        await ensureWorkbenchDir(root, 'boards');
        fs.writeFileSync(path.join(workbench, 'README.md'), 'edited');
        fs.rmSync(path.join(workbench, '.gitignore'));

        await ensureWorkbenchDir(root, 'boards');

        expect(fs.readFileSync(path.join(workbench, 'README.md'), 'utf-8')).toEqual('edited');
        expect(fs.readFileSync(path.join(workbench, '.gitignore'), 'utf-8')).toEqual('*.tmp\n');
        expect(fs.readFileSync(path.join(workbench, '.gitattributes'), 'utf-8')).toEqual(
            '*.json merge=binary\n',
        );
    });

    it.each(['', '.', '..', 'a/b', '../a', 'a\\b', '/a'])('rejects the name "%s"', async (name) => {
        const root = emptyProject();
        await expect(ensureWorkbenchDir(root, name)).rejects.toThrow('use a single folder name');
        expect(fs.readdirSync(root)).toEqual([]);
    });
});
