import { describe, it, expect } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parsePage, designDiff } from '../lib/semantic/regions.js';
import { classifyJayHtmlFile, partEvidence } from '../lib/changes/classify-jay-html.js';
import { verifyDesignSystemOnly, verifyFromTemplate } from '../lib/semantic/verify.js';
import type { PageTokens } from '../lib/changes/page-tokens.js';
import type { DesignDiff } from '../lib/semantic/regions.js';

const tokens: PageTokens = {
    check: (_property, value) => (value === '#6b7280' ? 'token' : 'other'),
};
const noDesignMd: PageTokens = { check: () => 'unknown' };

function sig(partial: Partial<DesignDiff['added'][number]>): DesignDiff['added'][number] {
    return {
        isRegion: false,
        isCopy: false,
        isRegionImport: false,
        tag: 'span',
        classes: [],
        styles: [],
        key: '',
        ...partial,
    };
}

describe('verifyDesignSystemOnly (DL#233 Q1 — additive + token-only)', () => {
    it('fails when a pre-existing element was changed/removed', () => {
        expect(verifyDesignSystemOnly({ added: [], removedOrChanged: 1 }, tokens)).toBe('fail');
    });

    it('passes an added copy of a region without DESIGN.md', () => {
        const diff: DesignDiff = {
            added: [sig({ isRegion: true, isCopy: true, tag: 'jay:card' })],
            removedOrChanged: 0,
        };
        expect(verifyDesignSystemOnly(diff, noDesignMd)).toBe('pass');
    });

    it('passes an added element whose inline-style values are tokens', () => {
        const diff: DesignDiff = {
            added: [sig({ styles: [['color', '#6b7280']] })],
            removedOrChanged: 0,
        };
        expect(verifyDesignSystemOnly(diff, tokens)).toBe('pass');
    });

    it('fails an added element with a non-token style value', () => {
        const diff: DesignDiff = {
            added: [sig({ styles: [['color', '#abcabc']] })],
            removedOrChanged: 0,
        };
        expect(verifyDesignSystemOnly(diff, tokens)).toBe('fail');
    });

    it('is unknown when a token-valued style add has no DESIGN.md', () => {
        const diff: DesignDiff = {
            added: [sig({ styles: [['color', '#6b7280']] })],
            removedOrChanged: 0,
        };
        expect(verifyDesignSystemOnly(diff, noDesignMd)).toBe('unknown');
    });
});

describe('parsePage + designDiff + verifyFromTemplate (DL#233)', () => {
    function tmpPage(content: string): { root: string; rel: string } {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'semantic-'));
        fs.mkdirSync(path.join(root, 'pages'), { recursive: true });
        fs.writeFileSync(path.join(root, 'pages', 'p.jay-html'), content);
        return { root, rel: 'pages/p.jay-html' };
    }
    const PAGE = (body: string) =>
        `<html><head><script type="application/jay-data">\ndata:\n    title: string\n</script></head><body>${body}</body></html>`;

    /** The design diff of the one design change between two pages. */
    function diffOf(base: string, cand: string): DesignDiff {
        const design = classifyJayHtmlFile('p.jay-html', base, cand).filter(
            (c) => c.kind === 'design',
        );
        expect(design.length).toBe(1);
        const parts = partEvidence(design[0])!;
        return designDiff(parts.base, parts.cand);
    }

    it('designDiff reports an added element and no removed/changed', () => {
        const diff = diffOf(
            PAGE('<p>Intro</p>'),
            PAGE('<p>Intro</p><span style="color:#6b7280">New</span>'),
        );
        expect(diff.removedOrChanged).toBe(0);
        expect(diff.added.map((e) => e.tag)).toEqual(['span']);
    });

    it('designDiff reports a re-themed existing element as removedOrChanged', () => {
        const diff = diffOf(PAGE('<h3 class="a">X</h3>'), PAGE('<h3 class="a b">X</h3>'));
        expect(diff.removedOrChanged).toBe(1);
    });

    it('designDiff sees the attributes of a marker on <body> itself', () => {
        const page = (cls: string) =>
            `<html><head></head><body jay-policy="page" class="${cls}"><p>X</p></body></html>`;
        const diff = diffOf(page('a'), page('b'));
        expect(diff.removedOrChanged).toBe(1);
    });

    it('verifyFromTemplate fails a page with no template region', async () => {
        const { root, rel } = tmpPage(PAGE('<h1>Plain</h1>'));
        const page = await parsePage(PAGE('<h1>Plain</h1>'), rel, root);
        expect(verifyFromTemplate(page!, ['components/templates/**'])).toBe('fail');
    });
});
