import { describe, it, expect } from 'vitest';
import path from 'path';
import { validateJayFiles, mergeTargetValidations } from '../lib/validate';

/**
 * Bug: one invalid binding is reported once per compile target (element, [SSR], [Markdown]).
 * Found in: design-log/294 - validate dedupes target validations.md
 * Expected: identical messages from several targets are reported once.
 * Actual: the same message appears 3 times — unprefixed, "[SSR] ", "[Markdown] ".
 */
describe('validate dedupes identical target validations (DL#294)', () => {
    const fixturesDir = path.resolve('./test/fixtures/validate');
    const singleBinding = path.join(fixturesDir, 'dedupe-invalid-binding');
    const twoBindings = path.join(fixturesDir, 'dedupe-two-invalid-bindings');

    for (const compileOnly of [false, true]) {
        describe(`compileOnly: ${compileOnly}`, () => {
            it('reports an invalid binding seen by every target exactly once, unprefixed', async () => {
                const result = await validateJayFiles({ path: singleBinding, compileOnly });

                expect(result.errors).toHaveLength(1);
                expect(result.errors[0].message).toMatch(
                    /^Failed to parse expression \[\{name \^= /,
                );
                expect(result.errors[0].stage).toBe('generate');
            });

            it('keeps distinct messages, element messages first', async () => {
                const result = await validateJayFiles({ path: twoBindings, compileOnly });

                expect(result.errors.map((error) => error.message)).toEqual([
                    expect.stringMatching(/^Failed to parse expression \[\{name \^= /),
                    expect.stringMatching(/^Failed to parse expression \[\{name ~~ /),
                ]);
            });
        });
    }
});

describe('mergeTargetValidations (DL#294)', () => {
    it('keeps an element message unprefixed even when other targets report it', () => {
        expect(
            mergeTargetValidations({ element: ['msg'], ssr: ['msg'], markdown: ['msg'] }),
        ).toEqual([{ message: 'msg', fromElement: true }]);
    });

    it('prefixes a message reported only by SSR', () => {
        expect(mergeTargetValidations({ element: [], ssr: ['msg'], markdown: [] })).toEqual([
            { message: '[SSR] msg', fromElement: false },
        ]);
    });

    it('combines targets as [SSR, Markdown] when only those report it', () => {
        expect(mergeTargetValidations({ element: [], ssr: ['msg'], markdown: ['msg'] })).toEqual([
            { message: '[SSR, Markdown] msg', fromElement: false },
        ]);
    });

    it('collapses a message repeated within one target', () => {
        expect(mergeTargetValidations({ element: [], ssr: [], markdown: ['a', 'a'] })).toEqual([
            { message: '[Markdown] a', fromElement: false },
        ]);
    });

    it('orders by first occurrence across targets: element, then SSR, then Markdown', () => {
        expect(
            mergeTargetValidations({ element: ['e'], ssr: ['s', 'e'], markdown: ['m', 's'] }),
        ).toEqual([
            { message: 'e', fromElement: true },
            { message: '[SSR, Markdown] s', fromElement: false },
            { message: '[Markdown] m', fromElement: false },
        ]);
    });
});
