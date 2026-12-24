import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'node-html-parser';
import { describe, it, expect } from 'vitest';
import { SourceFileCache } from '@jay-framework/compiler-shared-typescript';
import { validate } from '../../lib/validators/a11y-validator.js';
import type {
    JayHtmlValidationContext,
    JayHtmlValidationFinding,
} from '@jay-framework/compiler-shared';

/** DL#279 — `.focus()` on a ref to an element that cannot take focus. */

const FIXTURES = path.resolve(__dirname, '../fixtures/focus-non-focusable-ref');
const RULE = 'a11y/focus-non-focusable-ref';

function fixtureContext(
    fixture: string,
    template = 'page.jay-html',
    extra: Partial<JayHtmlValidationContext> = {},
): JayHtmlValidationContext {
    const relativePath = path.join(fixture, template);
    return {
        body: parse(fs.readFileSync(path.join(FIXTURES, relativePath), 'utf-8')),
        filePath: relativePath,
        projectRoot: FIXTURES,
        headlessImports: [],
        code: new SourceFileCache(FIXTURES).componentCode(path.join(FIXTURES, relativePath)),
        ...extra,
    };
}

function expectedFindings(fixture: string): JayHtmlValidationFinding[] {
    return JSON.parse(fs.readFileSync(path.join(FIXTURES, fixture, 'expected.json'), 'utf-8'));
}

async function ruleFindings(ctx: JayHtmlValidationContext): Promise<JayHtmlValidationFinding[]> {
    const findings = await validate(ctx);
    return findings.filter((f) => f.rule === RULE);
}

describe('DL#279 focus-non-focusable-ref', () => {
    it('flags non-focusable targets and stays silent on the exempt cases', async () => {
        expect(await ruleFindings(fixtureContext('basic'))).toEqual(expectedFindings('basic'));
    });

    it('follows what the code refers to, not how it is written', async () => {
        expect(await ruleFindings(fixtureContext('code-forms'))).toEqual(
            expectedFindings('code-forms'),
        );
    });

    it('judges each element kind with canTakeFocus', async () => {
        expect(await ruleFindings(fixtureContext('element-kinds'))).toEqual(
            expectedFindings('element-kinds'),
        );
    });

    it('skips a ref whose first segment is a headless import key, not every dotted ref', async () => {
        const ctx = fixtureContext('headless-key', 'page.jay-html', {
            headlessImports: [{ key: 'product', contractName: 'product-page' }],
        });
        expect(await ruleFindings(ctx)).toEqual(expectedFindings('headless-key'));
    });

    it('skips refs inside a headless instance, which has its own ref scope', async () => {
        expect(await ruleFindings(fixtureContext('headless-instance'))).toEqual(
            expectedFindings('headless-instance'),
        );
    });

    it('reads <name>.ts before page.ts', async () => {
        expect(await ruleFindings(fixtureContext('named-component', 'widget.jay-html'))).toEqual(
            expectedFindings('named-component'),
        );
    });

    it('finds nothing without a component file', async () => {
        expect(await ruleFindings(fixtureContext('no-component-file'))).toEqual(
            expectedFindings('no-component-file'),
        );
    });

    it('is suppressed with a11y: { allow-focus-non-focusable-ref: true }', async () => {
        const ctx = fixtureContext('basic', 'page.jay-html', {
            validationOverrides: { a11y: { 'allow-focus-non-focusable-ref': true } },
        });
        expect(await ruleFindings(ctx)).toEqual([]);
    });
});
