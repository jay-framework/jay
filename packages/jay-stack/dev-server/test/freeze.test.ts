import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createViteServer, FreezeStore, mkDevServer } from '../lib';

// @vitest-environment node

const tempDirs: string[] = [];

function emptyProject(): string {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'jay-freeze-')));
    tempDirs.push(root);
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"freeze-test"}');
    fs.writeFileSync(path.join(root, 'tsconfig.json'), '{"compilerOptions":{}}');
    return root;
}

const workbenchOf = (root: string) => path.join(root, '.jay-workbench');
const freezesOf = (root: string) => path.join(workbenchOf(root), 'freezes');
const jayRollupConfigOf = (root: string) => ({
    tsConfigFilePath: path.join(root, 'tsconfig.json'),
});

afterAll(() => tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

describe('FreezeStore (DL#281)', () => {
    it('saves one JSON file under .jay-workbench/freezes and reads it back', async () => {
        const root = emptyProject();
        const store = new FreezeStore(root);
        const entry = await store.save('/a', { title: 'A' }, '/:slug');

        expect(fs.readdirSync(freezesOf(root))).toEqual([`${entry.id}.json`]);
        expect(await store.get(entry.id)).toEqual(entry);
        expect(await store.list('/:slug')).toEqual([entry]);
    });

    it('renames and deletes a freeze', async () => {
        const root = emptyProject();
        const store = new FreezeStore(root);
        const entry = await store.save('/a', {});

        expect(await store.rename(entry.id, 'empty')).toEqual(true);
        expect(await store.get(entry.id)).toEqual({ ...entry, name: 'empty' });
        expect(fs.readdirSync(freezesOf(root))).toEqual([`${entry.id}.json`]);
        expect(await store.delete(entry.id)).toEqual(true);
        expect(await store.list()).toEqual([]);
    });

    it('does not create the folder when nothing is saved', async () => {
        const root = emptyProject();
        const store = new FreezeStore(root);

        expect(await store.get('x')).toEqual(undefined);
        expect(await store.list()).toEqual([]);
        expect(await store.rename('x', 'name')).toEqual(false);
        expect(await store.delete('x')).toEqual(false);
        expect(fs.existsSync(workbenchOf(root))).toEqual(false);
    });

    it('treats an id that points outside the folder as not found', async () => {
        const root = emptyProject();
        const store = new FreezeStore(root);
        await store.save('/a', {});

        expect(await store.get('../../package')).toEqual(undefined);
        expect(await store.rename('../../package', 'name')).toEqual(false);
        expect(await store.delete('../../package')).toEqual(false);
        expect(fs.readFileSync(path.join(root, 'package.json'), 'utf-8')).toEqual(
            '{"name":"freeze-test"}',
        );
    });
});

describe('freezes and the dev server (DL#281)', () => {
    it('keeps freezes across a restart that wipes the build folder, beside other tool folders', async () => {
        const root = emptyProject();
        const pagesRootFolder = path.join(root, 'src', 'pages');
        fs.mkdirSync(pagesRootFolder, { recursive: true });
        const start = () =>
            mkDevServer({
                projectRootFolder: root,
                pagesRootFolder,
                jayRollupConfig: jayRollupConfigOf(root),
                httpServer: http.createServer(),
            });

        const first = await start();
        const entry = await first.freezeStore!.save('/', { title: 'A' });
        await first.viteServer.close();
        const oldFreezes = path.join(root, 'build', 'dev', 'freezes');
        fs.mkdirSync(oldFreezes, { recursive: true });

        const second = await start();
        const restored = await second.freezeStore!.get(entry.id);
        const boardsDir = await second.service.ensureWorkbenchDir('boards');
        await second.viteServer.close();

        expect(restored).toEqual(entry);
        expect(boardsDir).toEqual(path.join(workbenchOf(root), 'boards'));
        expect(fs.existsSync(oldFreezes)).toEqual(false);
    });

    it('is not watched by Vite, even when the pages folder is the project root', async () => {
        const root = emptyProject();
        const vite = await createViteServer({
            projectRoot: root,
            jayRollupConfig: jayRollupConfigOf(root),
            httpServer: http.createServer(),
            logLevel: 'silent',
        });
        try {
            const events: string[] = [];
            const ready = new Promise<void>((resolve) => vite.watcher.once('ready', resolve));
            await Promise.race([ready, sleep(2000)]);
            vite.watcher.on('all', (_event, file) => events.push(path.relative(root, file)));

            await new FreezeStore(root).save('/', {});
            // Written last: once it is reported, a watched freeze would have been too.
            fs.writeFileSync(path.join(root, 'control.json'), '{}');
            await vi.waitFor(() => expect(events.at(-1)).toEqual('control.json'), 5000);
            await sleep(300);

            expect(events).toEqual(['control.json']);
        } finally {
            await vite.close();
        }
    });
});
