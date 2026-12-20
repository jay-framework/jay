import { describe, it, expect } from 'vitest';
import path from 'path';
import { validateJayFiles } from '../lib/validate';

// DL#276 — page variants (`page.<name>.jay-html` beside `page.jay-html`). Three validate rules; every
// message starts with its rule code. Tests assert on returned findings only.

const fixture = path.resolve('./test/fixtures/validate/page-variants');

type Finding = { file: string; message: string };
const pageVariantFindings = (list: Finding[]) =>
    list
        .filter((f) => f.message.startsWith('PAGE-VARIANT-'))
        .map((f) => ({ file: f.file, message: f.message }))
        .sort((a, b) => (a.file + a.message).localeCompare(b.file + b.message));

describe('validate — page variants (DL#276)', () => {
    async function validateFixture() {
        return validateJayFiles({ path: path.join(fixture, 'pages'), projectRoot: fixture });
    }

    it('reports a variant name outside the grammar and a variant bound to another contract', async () => {
        const result = await validateFixture();
        expect(pageVariantFindings(result.errors)).toEqual([
            {
                file: 'pages/home/page.Hero_v2.jay-html',
                message:
                    'PAGE-VARIANT-NAME: "Hero_v2" is not a valid page variant name — use lowercase ' +
                    'letters, digits and dashes (e.g. page.hero-v2.jay-html). The dev server does not serve it.',
            },
            {
                file: 'pages/mismatch/page.b.jay-html',
                message:
                    'PAGE-VARIANT-CONTRACT: page variant "b" binds contract "./other.jay-contract", ' +
                    'but page.jay-html binds "./page.jay-contract". A variant shares page.ts, so it must ' +
                    'bind the same page contract.',
            },
        ]);
    });

    it('warns about a variant with no page.jay-html beside it', async () => {
        const result = await validateFixture();
        expect(pageVariantFindings(result.warnings)).toEqual([
            {
                file: 'pages/orphan/page.b.jay-html',
                message:
                    'PAGE-VARIANT-ORPHAN: page variant "b" has no page.jay-html beside it, so the ' +
                    'folder is not a route and the variant is never served.',
            },
        ]);
    });
});
