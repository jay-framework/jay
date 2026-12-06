import { resolve } from 'path';
import { describe, it, expect } from 'vitest';
import { validateReducedMotionJs } from '../../lib/tools';
import { checkJsMotionSource } from '../../lib/validators/reduced-motion-js';

const PROJECT = resolve(__dirname, '../fixtures/reduced-motion-js/project');
const SUGGESTION =
    "Check window.matchMedia('(prefers-reduced-motion: reduce)').matches and use behavior: 'instant' / skip the animation when it is true. See design-system-validator agent-kit/designer/reduced-motion.md.";

describe('validateReducedMotionJs (DL#252)', () => {
    // One fixture project covers all cases: ungated .ts and .tsx files warn; a file that
    // mentions prefers-reduced-motion, .d.ts, *.test.ts and test/ files are skipped.
    it('should warn per ungated file with the first matching line, skipping gated and test files', async () => {
        expect(await validateReducedMotionJs({ projectRoot: PROJECT })).toEqual([
            {
                severity: 'warning',
                file: 'src/components/spin.tsx',
                message:
                    '[reduced-motion/js-motion] line 2: .animate( runs motion without checking prefers-reduced-motion',
                suggestion: SUGGESTION,
            },
            {
                severity: 'warning',
                file: 'src/pages/scroll.ts',
                message:
                    "[reduced-motion/js-motion] line 2: behavior: 'smooth' runs motion without checking prefers-reduced-motion",
                suggestion: SUGGESTION,
            },
        ]);
    });

    it('should return no findings when the project has no src directory', async () => {
        expect(await validateReducedMotionJs({ projectRoot: resolve(PROJECT, 'src/lib') })).toEqual(
            [],
        );
    });

    describe('comments, strings and templates (pre-merge review)', () => {
        const FILE = 'src/x.ts';
        function jsMotion(line: number, label: string) {
            return {
                severity: 'warning',
                file: FILE,
                message: `[reduced-motion/js-motion] line ${line}: ${label} runs motion without checking prefers-reduced-motion`,
                suggestion: SUGGESTION,
            };
        }

        /**
         * Bug: the JS check matched raw text, so a comment that mentions the pattern warned.
         * Found in: pre-merge review of DL#252 (reduced-motion-js.ts read raw lines).
         * Expected: no finding. Actual: js-motion warning on line 1.
         */
        it('should not warn on behavior: smooth inside a comment', () => {
            expect(checkJsMotionSource(FILE, "// never use behavior: 'smooth' here\n")).toEqual(
                undefined,
            );
        });

        /**
         * Bug: `.animate(` inside a string literal warned.
         * Expected: no finding. Actual: js-motion warning on line 1.
         */
        it('should not warn on .animate( inside a string', () => {
            expect(checkJsMotionSource(FILE, 'const s = "call el.animate(";\n')).toEqual(undefined);
        });

        /**
         * Bug: any mention of prefers-reduced-motion (even in a comment) gated the whole file.
         * Expected: a comment is not a gate; only matchMedia(...prefers-reduced-motion...) in code is.
         * Actual: no finding.
         */
        it('should warn when prefers-reduced-motion appears only in a comment', () => {
            const source =
                "// TODO prefers-reduced-motion\nel.scrollIntoView({ behavior: 'smooth' });\n";
            expect(checkJsMotionSource(FILE, source)).toEqual(jsMotion(2, "behavior: 'smooth'"));
        });

        /**
         * Bug: the regex required `behavior:` with no space before the colon.
         * Expected: js-motion warning. Actual: no finding.
         */
        it('should warn on behavior : smooth with a space before the colon', () => {
            expect(checkJsMotionSource(FILE, "el.scrollTo({ behavior : 'smooth' });\n")).toEqual(
                jsMotion(1, "behavior: 'smooth'"),
            );
        });

        /**
         * Bug: a template literal value was not recognised.
         * Expected: js-motion warning. Actual: no finding.
         */
        it('should warn on behavior: `smooth` as a template literal', () => {
            expect(checkJsMotionSource(FILE, 'el.scrollTo({ behavior: `smooth` });\n')).toEqual(
                jsMotion(1, "behavior: 'smooth'"),
            );
        });

        it('should not warn when matchMedia checks prefers-reduced-motion in code', () => {
            const source =
                "const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;\nel.scrollTo({ behavior: reduce ? 'instant' : 'smooth' });\nel.scrollTo({ behavior: 'smooth' });\n";
            expect(checkJsMotionSource(FILE, source)).toEqual(undefined);
        });
    });

    describe('quoted keys (final review)', () => {
        const QUOTED_FILE = 'src/pages/x.ts';
        const finding = (label: string) => ({
            severity: 'warning',
            file: QUOTED_FILE,
            message: `[reduced-motion/js-motion] line 1: ${label} runs motion without checking prefers-reduced-motion`,
            suggestion: SUGGESTION,
        });

        /**
         * Bug: a quoted `behavior` key was not detected (masking blanks the key text).
         * Found in: final review of DL#252 (reduced-motion-js.ts SMOOTH_BEHAVIOR).
         * Expected: js-motion warning. Actual: no finding.
         */
        it("should warn on {'behavior':'smooth'}", () => {
            expect(
                checkJsMotionSource(QUOTED_FILE, "el.scrollTo({'behavior':'smooth'});\n"),
            ).toEqual(finding("behavior: 'smooth'"));
        });

        it('should warn on {"behavior": "smooth"}', () => {
            expect(
                checkJsMotionSource(QUOTED_FILE, 'el.scrollTo({"behavior": "smooth"});\n'),
            ).toEqual(finding("behavior: 'smooth'"));
        });

        it("should not warn on a quoted behavior key whose value is 'auto'", () => {
            expect(checkJsMotionSource(QUOTED_FILE, "el.scrollTo({'behavior':'auto'});\n")).toEqual(
                undefined,
            );
        });
    });
});
