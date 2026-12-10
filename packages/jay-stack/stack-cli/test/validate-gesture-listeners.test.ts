import { describe, it, expect } from 'vitest';
import path from 'path';
import os from 'os';
import { promises as fsp } from 'fs';
import { checkDirectDocumentAccess, checkTouchListeners, validateJayFiles } from '../lib/validate';
import { readComponentSource, type ComponentSource } from '../lib/component-source';

/** DL#248 — swipe-touch-listener line scan (rows 22–30 of the design log). */

const TAIL =
    ' — build swipes with CSS scroll-snap, or pointer events for drag. ' +
    'Suppress with // jay-gesture: allow on the same line. See agent-kit/developer/component-refs.md#gestures';

const warning = (file: string, line: number, match: string) =>
    `[swipe-touch-listener] ${file}:${line} — Touch listener "${match}"${TAIL}`;

async function component(lines: string[], basename = 'page'): Promise<ComponentSource> {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dl243-'));
    await fsp.writeFile(
        path.join(dir, `${basename}.jay-html`),
        '<html><body><div></div></body></html>',
    );
    await fsp.writeFile(path.join(dir, `${basename}.ts`), lines.join('\n') + '\n');
    return readComponentSource(path.join(dir, `${basename}.ts`));
}

describe('checkTouchListeners (DL#248)', () => {
    it('22: addEventListener touchmove, with its line', async () => {
        const file = await component([
            'const x = 1;',
            "refs.card.addEventListener('touchmove', onMove);",
        ]);
        expect(checkTouchListeners(file)).toEqual([
            warning('page.ts', 2, "addEventListener('touchmove'"),
        ]);
    });

    it('23: double-quoted touchstart', async () => {
        const file = await component(['refs.card.addEventListener("touchstart", onStart);']);
        expect(checkTouchListeners(file)).toEqual([
            warning('page.ts', 1, 'addEventListener("touchstart"'),
        ]);
    });

    it('24: ontouch* ref handlers', async () => {
        const file = await component([
            'refs.x.ontouchend(() => {});',
            'refs.x.ontouchstart$((e) => e);',
            'refs.x.ontouchcancel(() => {});',
        ]);
        expect(checkTouchListeners(file)).toEqual([
            warning('page.ts', 1, '.ontouchend('),
            warning('page.ts', 2, '.ontouchstart$('),
            warning('page.ts', 3, '.ontouchcancel('),
        ]);
    });

    it('25: touchcancel listener', async () => {
        const file = await component(["el.addEventListener('touchcancel', reset);"]);
        expect(checkTouchListeners(file)).toEqual([
            warning('page.ts', 1, "addEventListener('touchcancel'"),
        ]);
    });

    it('26: pointermove is not flagged', async () => {
        const file = await component(["refs.handle.addEventListener('pointermove', onDrag);"]);
        expect(checkTouchListeners(file)).toEqual([]);
    });

    it('27: // jay-gesture: allow suppresses the line', async () => {
        const file = await component([
            "refs.x.addEventListener('touchmove', f); // jay-gesture: allow",
        ]);
        expect(checkTouchListeners(file)).toEqual([]);
    });

    it('28: // jay-dom: allow does not suppress the gesture warning', async () => {
        const file = await component([
            "refs.x.addEventListener('touchmove', f); // jay-dom: allow",
        ]);
        expect(checkTouchListeners(file)).toEqual([
            warning('page.ts', 1, "addEventListener('touchmove'"),
        ]);
    });

    it('29: a <basename>.ts component file is scanned', async () => {
        const file = await component(["refs.x.addEventListener('touchend', f);"], 'card');
        expect(checkTouchListeners(file)).toEqual([
            warning('card.ts', 1, "addEventListener('touchend'"),
        ]);
    });

    it('30: document touch listener gives one DOM warning and one gesture warning', async () => {
        const file = await component(["document.addEventListener('touchmove', f);"]);
        expect(checkDirectDocumentAccess(file, { hasA11yValidator: false })).toHaveLength(1);
        expect(checkTouchListeners(file)).toEqual([
            warning('page.ts', 1, "addEventListener('touchmove'"),
        ]);
    });

    /**
     * Bug: the line scan matched text inside comments and string literals.
     * Found in: pre-merge review of DL#248 (validate.ts checkTouchListeners).
     * Expected: no warning for a comment or a string that mentions a touch listener.
     * Actual: one [SWIPE-TOUCH-LISTENER] (now swipe-touch-listener) warning per such line.
     */
    it('should not warn on a touch listener inside a comment or a string literal', async () => {
        const file = await component([
            "// don't use addEventListener('touchstart', …)",
            "/* refs.x.addEventListener('touchmove', f) */",
            'const hint = "addEventListener(\'touchstart\'";',
            'const docs = `refs.x.ontouchend(() => {})`;',
        ]);
        expect(checkTouchListeners(file)).toEqual([]);
    });

    /**
     * Bug: a touch handler set by property assignment was not flagged.
     * Found in: final review of DL#248 (validate.ts TOUCH_LISTENER_CALLS).
     * Expected: `el.ontouchstart = ...` warns; `==` / `===` comparisons do not.
     * Actual: 0 warnings for the assignment.
     */
    it('should warn on an ontouch* property assignment but not on a comparison', async () => {
        const file = await component([
            'el.ontouchstart = (e) => {};',
            'el.ontouchend=onEnd;',
            'if (el.ontouchmove == null) {}',
            'if (el.ontouchcancel === handler) {}',
            "const s = 'el.ontouchmove = x';",
        ]);
        expect(checkTouchListeners(file)).toEqual([
            warning('page.ts', 1, '.ontouchstart ='),
            warning('page.ts', 2, '.ontouchend='),
        ]);
    });

    it('a real listener after a comment on the same file is still reported', async () => {
        const file = await component([
            '// swipe handling',
            "refs.x.addEventListener('touchstart', f); // not passive",
        ]);
        expect(checkTouchListeners(file)).toEqual([
            warning('page.ts', 2, "addEventListener('touchstart'"),
        ]);
    });
});

/**
 * Bug: every .jay-html in a folder falls back to the same page.ts, so a shared page.ts was read
 * twice per jay-html and its touch-listener and DOM-access warnings were reported once per file.
 * Found in: pre-merge review of DL#248 (validate.ts jay-html loop).
 * Expected: each warning once per run. Actual: once per jay-html file in the folder.
 */
describe('jay-stack validate with two jay-html files sharing one page.ts', () => {
    it('reports each touch-listener and DOM-access warning once', async () => {
        const fixtures = path.resolve(__dirname, 'fixtures/swipe-gestures');
        const result = await validateJayFiles({ path: path.join(fixtures, 'shared-page-ts') });
        const componentWarnings = result.warnings
            .map((w) => w.message)
            .filter((message) => message.includes('page.ts:'));
        expect(componentWarnings).toEqual([
            'page.ts:2 — Direct DOM access "document.querySelector" — use Jay refs instead. ' +
                'Suppress with // jay-dom: allow on the same line. ' +
                'See agent-kit/developer/component-refs.md',
            warning('page.ts', 3, "addEventListener('touchmove'"),
        ]);
    });
});
