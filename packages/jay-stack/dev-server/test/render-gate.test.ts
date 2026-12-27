import { describe, it, expect } from 'vitest';
import { RenderGate } from '../lib/render-gate';

/** A step the test finishes by hand, recording when it starts and ends. */
function step(name: string, log: string[]) {
    let finish!: () => void;
    const done = new Promise<void>((resolve) => (finish = resolve));
    const run = async () => {
        log.push(`${name} start`);
        await done;
        log.push(`${name} end`);
    };
    return { run, finish };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('RenderGate (DL#287)', () => {
    it('runs renders concurrently', async () => {
        const gate = new RenderGate();
        const log: string[] = [];
        const a = step('render a', log);
        const b = step('render b', log);

        const rendering = [gate.render(a.run), gate.render(b.run)];
        await settle();
        a.finish();
        b.finish();
        await Promise.all(rendering);

        expect(log).toEqual(['render a start', 'render b start', 'render a end', 'render b end']);
    });

    it('starts an invalidation only after in-flight renders finish', async () => {
        const gate = new RenderGate();
        const log: string[] = [];
        const render = step('render', log);
        const invalidation = step('invalidate', log);

        const rendering = gate.render(render.run);
        await settle();
        const invalidating = gate.invalidate(invalidation.run);
        await settle();
        render.finish();
        await rendering;
        await settle();
        invalidation.finish();
        await invalidating;

        expect(log).toEqual(['render start', 'render end', 'invalidate start', 'invalidate end']);
    });

    it('holds renders that start during an invalidation until it finishes', async () => {
        const gate = new RenderGate();
        const log: string[] = [];
        const invalidation = step('invalidate', log);
        const render = step('render', log);

        const invalidating = gate.invalidate(invalidation.run);
        await settle();
        const rendering = gate.render(render.run);
        await settle();
        invalidation.finish();
        await invalidating;
        await settle();
        render.finish();
        await rendering;

        expect(log).toEqual(['invalidate start', 'invalidate end', 'render start', 'render end']);
    });

    it('keeps serving renders after a failed invalidation', async () => {
        const gate = new RenderGate();

        await expect(gate.invalidate(() => Promise.reject(new Error('boom')))).rejects.toThrow(
            'boom',
        );

        expect(await gate.render(async () => 'rendered')).toEqual('rendered');
    });
});
