import { parse } from 'node-html-parser';
import { describe, it, expect } from 'vitest';
import { validateComponents, validateTokens } from '../../lib/tools';
import type { JayHtmlValidationContext } from '@jay-framework/compiler-shared';
import path from 'node:path';

/**
 * DL#273: the CSS validators against a DESIGN.md that uses spec YAML groups (`colors: surface: base:`)
 * and references (`{colors.brand.primary}`). They read the parser's flattened names (`surface.base`).
 */
const fixturesDir = path.join(__dirname, '..', 'fixtures', 'grouped');

function makeContext(html: string): JayHtmlValidationContext {
    const root = parse(html);
    const css = root
        .querySelectorAll('style')
        .map((style) => style.textContent)
        .join('\n');
    return {
        body: root.querySelector('body') || root,
        css: css || undefined,
        filePath: path.join(fixturesDir, 'page.jay-html'),
        projectRoot: fixturesDir,
        headlessImports: [],
    };
}

function withoutGuide(findings: any[]) {
    return findings.filter((f: any) => f.message !== '');
}

describe('validators with grouped DESIGN.md tokens', () => {
    it('accepts colors and spacing defined inside groups (and a color defined by a reference)', async () => {
        const ctx = makeContext(`<html><body>
            <style>
                .card { background-color: #f9f5f2; color: #1b1a19; padding: 24px; margin: 16px; }
                .cta { color: #e2552d; }
            </style>
            <div class="card">Text</div>
            <a class="cta">Go</a>
        </body></html>`);
        expect(withoutGuide(await validateTokens(ctx))).toEqual([]);
    });

    it('suggests the grouped token by its full reference path', async () => {
        const ctx = makeContext(`<html><body>
            <style>.card { background-color: #fefefe; }</style>
            <div class="card">Text</div>
        </body></html>`);
        const findings = withoutGuide(await validateTokens(ctx));
        expect(findings.map((finding) => finding.suggestion)).toEqual([
            expect.stringMatching(/^Use token \{colors\.surface\.raised\} \("#ffffff"\)/),
        ]);
    });

    it('checks a component spec that references grouped tokens', async () => {
        const ctx = makeContext(`<html><body>
            <style>.button { background-color: #ffffff; }</style>
            <button class="button">Buy</button>
        </body></html>`);
        const findings = withoutGuide(await validateComponents(ctx));
        expect(findings.map((finding) => finding.message)).toEqual([
            'DESIGN.md components.button on <button class="button" > "Buy":\n  1. background-color should be {colors.brand.primary} (#e2552d), found "#ffffff"',
        ]);
    });
});
