import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { changedSinceLastEvent } from '../lib/watch-events';

const dirs: string[] = [];

function tmpFile(content: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-events-'));
    dirs.push(dir);
    const file = path.join(dir, 'page.jay-html');
    fs.writeFileSync(file, content);
    return file;
}

afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('changedSinceLastEvent (DL#287)', () => {
    it('reports the first event for a file', () => {
        const changed = changedSinceLastEvent();
        expect(changed(tmpFile('a'))).toBe(true);
    });

    it('drops a repeated event when the file did not change', () => {
        const changed = changedSinceLastEvent();
        const file = tmpFile('a');
        expect([changed(file), changed(file), changed(file)]).toEqual([true, false, false]);
    });

    it('reports an event after the file changed', () => {
        const changed = changedSinceLastEvent();
        const file = tmpFile('a');
        changed(file);
        fs.writeFileSync(file, 'ab');
        expect(changed(file)).toBe(true);
    });

    it('reports a removal once, and the file coming back', () => {
        const changed = changedSinceLastEvent();
        const file = tmpFile('a');
        changed(file);
        fs.rmSync(file);
        const removed = [changed(file), changed(file)];
        fs.writeFileSync(file, 'a');
        expect([...removed, changed(file)]).toEqual([true, false, true]);
    });

    it('keeps separate state per filter', () => {
        const file = tmpFile('a');
        const first = changedSinceLastEvent();
        const second = changedSinceLastEvent();
        expect([first(file), second(file)]).toEqual([true, true]);
    });
});
