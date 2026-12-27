import path from 'path';
import { stripVTControlCharacters } from 'util';
import { parseSource, SourceFileCache } from '@jay-framework/compiler-shared-typescript';
import { getLogger, setLogger } from '@jay-framework/logger';
import { checkSuppressionComments, reportedFinding } from '../lib/code-findings';
import {
    printJayValidationResult,
    validateJayFiles,
    type ValidationWarning,
} from '../lib/validate';

/** DL#284 — code findings end to end: helper files, one report per file, `jay-allow`, plugins. */

const root = path.resolve(__dirname, 'fixtures/validate/component-code');

const inCode = (findings: ValidationWarning[]) =>
    findings
        .filter((finding) => finding.line !== undefined)
        .map(({ file, line, rule, message }) => `${file}:${line} ${rule ?? message}`);

const allowHint = (rule: string) =>
    `Suppress with // jay-allow: ${rule} on the same line or the line above.`;

describe('component code findings in a validate run', () => {
    const run = () => validateJayFiles({ path: path.join(root, 'src/pages'), projectRoot: root });

    it('reports what is not suppressed, in the page and in helpers, each file once', async () => {
        const { warnings } = await run();
        // Pages are scanned in file-system order.
        expect(inCode(warnings).sort()).toEqual(
            [
                'src/pages/cart/page.ts:7 dom/direct-access',
                'src/pages/cart/page.ts:8 dom/direct-access',
                'src/pages/cart/page.ts:9 dom/direct-access',
                'src/pages/cart/page.ts:10 dom/direct-access',
                'src/pages/cart/page.ts:9 "jay-dom: allow" no longer suppresses anything. ' +
                    'Use // jay-allow: dom/direct-access (or dom/body-style-overflow for a scroll lock).',
                'src/pages/cart/page.ts:10 This jay-allow comment suppresses nothing: it must name each rule, ' +
                    'as in // jay-allow: <prefix>/<rule>[, <prefix>/<rule>] [-- reason].',
                'src/lib/dom-helpers.js:1 dom/direct-access',
                'src/lib/dom-helpers.js:4 html/raw-sink',
                'src/pages/cart/page.ts:12 inp/blocking-dialog',
                'src/lib/dom-helpers.js:6 code-plugin/no-legacy',
            ].sort(),
        );
    });

    it('does not suppress a plugin error', async () => {
        const { errors } = await run();
        expect(errors).toEqual([
            {
                file: 'src/lib/dom-helpers.js',
                line: 8,
                rule: 'code-plugin/no-forbidden',
                message: 'forbidden() is not allowed.',
                stage: 'plugin',
                source: 'code-plugin/calls',
                suggestion: undefined,
            },
        ]);
    });

    it('adds the suppression hint to built-in and plugin warnings', async () => {
        const { warnings } = await run();
        const messageAt = (file: string, line: number) =>
            warnings.find((w) => w.file === file && w.line === line)!.message;
        expect(messageAt('src/lib/dom-helpers.js', 1)).toEqual(
            'Direct DOM access "document.querySelector" — use Jay refs instead. ' +
                `See agent-kit/developer/component-refs.md. ${allowHint('dom/direct-access')}`,
        );
        expect(messageAt('src/lib/dom-helpers.js', 4)).toEqual(
            'Raw HTML sink "innerHTML =". Use a text binding, or an html-content tag with data ' +
                'sanitized at the source. See agent-kit/developer/html-safety.md. ' +
                'Suppress with // jay-allow: html/raw-sink -- <reason> on the same line or the line above ' +
                '(the reason is required).',
        );
        expect(messageAt('src/lib/dom-helpers.js', 6)).toEqual(
            `legacy() is not allowed. ${allowHint('code-plugin/no-legacy')}`,
        );
    });
});

describe('leftover markers', () => {
    it.each([
        ['jay-gesture: allow', '// jay-allow: gesture/swipe-touch-listener'],
        [
            'jay-inp: allow',
            '// jay-allow: inp/blocking-dialog or // jay-allow: inp/settimeout-zero-yield',
        ],
        ['jay-validations: RAW-HTML-SINK', '// jay-allow: html/raw-sink -- <reason>'],
    ])('%s names its replacement', (marker, replacement) => {
        const source = parseSource('/project/page.ts', `a(); // ${marker} why`, '/project');
        expect(checkSuppressionComments(source)).toEqual([
            {
                severity: 'warning',
                message: `"${marker}" no longer suppresses anything. Use ${replacement}.`,
                location: { file: 'page.ts', line: 1 },
            },
        ]);
    });
});

describe('reportedFinding', () => {
    it('leaves a jay-html finding unchanged', () => {
        const finding = { severity: 'warning' as const, message: 'x', rule: 'a11y/x' };
        expect(reportedFinding(finding, new SourceFileCache(root))).toBe(finding);
    });
});

describe('printJayValidationResult', () => {
    it('prints file:line for a finding in component code', async () => {
        const lines: string[] = [];
        const logger = getLogger();
        setLogger({
            ...logger,
            important: (line: string) => void lines.push(stripVTControlCharacters(line)),
        } as typeof logger);
        try {
            const result = await validateJayFiles({
                path: path.join(root, 'src/pages'),
                projectRoot: root,
            });
            printJayValidationResult(result, {});
        } finally {
            setLogger(logger);
        }
        const places = lines
            .map((line) => /[⚠❌] (src\/lib\/\S+)/.exec(line)?.[1])
            .filter((place) => place !== undefined);
        expect(places).toEqual([
            'src/lib/dom-helpers.js:1',
            'src/lib/dom-helpers.js:4',
            'src/lib/dom-helpers.js:8',
            'src/lib/dom-helpers.js:6',
        ]);
    });
});

/**
 * Bug: validate crashed on `for (;;)` and `{ ...spread }` in a file the page imports (customer
 * report on 0.26.16; passed on 0.26.11).
 * Found in: design-log/286 - validate crashes on for-loops and object spread.md
 * Expected: valid code passes with no errors.
 * Actual: "Cannot read properties of undefined (reading 'kind')" / "(reading 'name')" on the page.
 */
describe('validate on valid JS patterns (DL#286)', () => {
    it('should pass a page whose helper uses for (;;) and object spread', async () => {
        const projectRoot = path.resolve(__dirname, 'fixtures/validate/valid-js-patterns');
        const { errors } = await validateJayFiles({
            path: path.join(projectRoot, 'src/pages'),
            projectRoot,
        });
        expect(errors).toEqual([]);
    });
});
