import { describe, it, expect } from 'vitest';
import path from 'path';
import os from 'os';
import { promises as fsp, readFileSync } from 'fs';
import { parseJayFile, JAY_IMPORT_RESOLVER } from '@jay-framework/compiler-jay-html';
import {
    validateJayFiles,
    checkUnusedHeadlessImports,
    type ValidationWarning,
} from '../lib/validate';
import { syncPageContent } from '../lib/run-sync';

/**
 * Bug: `jay-stack validate` does not warn about an unused `application/jay-headless` import.
 * `jay-stack sync` carries nested imports into a page and never removes them, so when an agent
 * removes a component from the body its import lingers in the head.
 * Expected: an inline (non-keyed) import whose tag (as= ▸ plugin contract name ▸ param-cased local
 *   contract name) has no `<jay:TAG>` element in the body gets one UNUSED-HEADLESS-IMPORT warning,
 *   located on the page file, naming the tag and suggesting removal; suppressible with
 *   jay-validations="UNUSED-HEADLESS-IMPORT" on the import. Keyed imports bind page ViewState and
 *   are never "unused".
 * Actual: no warning at all.
 */

const fixturesDir = path.resolve(__dirname, './fixtures/validate/unused-headless-import');
const RULE = 'UNUSED-HEADLESS-IMPORT';

async function validateFixtures() {
    return validateJayFiles({ path: fixturesDir, projectRoot: fixturesDir });
}

function unusedImportWarnings(warnings: ValidationWarning[], file: string): ValidationWarning[] {
    return warnings.filter((w) => w.file === file && w.message.startsWith(`${RULE}:`));
}

function expectedWarning(file: string, contract: string, tag: string): ValidationWarning {
    return {
        file,
        message:
            `${RULE}: The headless import contract="${contract}" backs <jay:${tag}>, but the body has no ` +
            `<jay:${tag}> element. Remove the import from <head>, or suppress with ` +
            `jay-validations="${RULE}" on the import. See agent-kit/designer/validation-guide.md.`,
    };
}

describe(RULE, () => {
    it('parses every fixture page without errors', async () => {
        const result = await validateFixtures();
        expect(result.errors).toEqual([]);
    });

    it('warns once about an unused local headless import, naming the tag and suggesting removal', async () => {
        const result = await validateFixtures();
        expect(unusedImportWarnings(result.warnings, 'unused-local.jay-html')).toEqual([
            expectedWarning('unused-local.jay-html', './components/card/card.jay-contract', 'card'),
        ]);
    });

    it('warns about an unused plugin headless import', async () => {
        const result = await validateFixtures();
        expect(unusedImportWarnings(result.warnings, 'unused-plugin.jay-html')).toEqual([
            expectedWarning('unused-plugin.jay-html', 'widget', 'widget'),
        ]);
    });

    it('does not warn when the body uses the import tag', async () => {
        const result = await validateFixtures();
        expect(unusedImportWarnings(result.warnings, 'used-local.jay-html')).toEqual([]);
    });

    it('does not warn when the body uses the as= alias tag', async () => {
        const result = await validateFixtures();
        expect(unusedImportWarnings(result.warnings, 'used-alias.jay-html')).toEqual([]);
    });

    it('does not warn about a keyed import (it binds page ViewState, not an inline tag)', async () => {
        const result = await validateFixtures();
        expect(unusedImportWarnings(result.warnings, 'keyed.jay-html')).toEqual([]);
    });

    it('does not warn when the import carries jay-validations="UNUSED-HEADLESS-IMPORT"', async () => {
        const result = await validateFixtures();
        // The same import without the attribute warns (unused-local), so the silence here is the suppression.
        const silencedByAttribute = {
            unsuppressed: unusedImportWarnings(result.warnings, 'unused-local.jay-html').length,
            suppressed: unusedImportWarnings(result.warnings, 'suppressed.jay-html').length,
        };
        expect(silencedByAttribute).toEqual({ unsuppressed: 1, suppressed: 0 });
    });
});

const CARD_IMPORT = `<script type="application/jay-headless" contract="./components/card/card.jay-contract"></script>`;
const WIDGET_IMPORT = `<script type="application/jay-headless" plugin="widget" contract="widget"></script>`;
const CARD_TEMPLATE = '../region-sync/components/card/card.jay-html';

function page(
    head: string,
    body: string,
    data = 'title: string\n    show: boolean\n    items:\n      - name: string',
): string {
    return `<html>
<head>
    <script type="application/jay-data">
data:
    ${data}
    </script>
    ${head}
</head>
<body>
<div>
    ${body}
</div>
</body>
</html>`;
}

async function parsePage(content: string, dir = fixturesDir) {
    const parsed = await parseJayFile(content, 'page', dir, {}, JAY_IMPORT_RESOLVER, dir);
    expect(parsed.validations).toEqual([]);
    return parsed.val!;
}

async function unusedTags(content: string): Promise<string[]> {
    const messages = checkUnusedHeadlessImports(await parsePage(content));
    return messages.map((m) => m.match(/backs <jay:([^>]+)>/)![1]);
}

describe(`${RULE} — edge cases (DL#290 V2)`, () => {
    it('counts a region used only inside forEach', async () => {
        const content = page(
            CARD_IMPORT,
            `<ul><li forEach="items" trackBy="name"><jay:card><h3>{heading}</h3></jay:card></li></ul>`,
        );
        expect(await unusedTags(content)).toEqual([]);
    });

    it('counts a region used only inside if', async () => {
        const content = page(
            CARD_IMPORT,
            `<section if="show"><jay:card><h3>{heading}</h3></jay:card></section>`,
        );
        expect(await unusedTags(content)).toEqual([]);
    });

    it("counts a region nested inside another <jay:X>'s children", async () => {
        const content = page(
            CARD_IMPORT + WIDGET_IMPORT,
            `<jay:card><h3>{heading}</h3><jay:widget><span>{label}</span></jay:widget></jay:card>`,
        );
        expect(await unusedTags(content)).toEqual([]);
    });

    it('matches the tag case-insensitively', async () => {
        const content = page(CARD_IMPORT, `<jay:Card><h3>{heading}</h3></jay:Card>`);
        expect(await unusedTags(content)).toEqual([]);
    });

    it('uses the as= alias as the tag for an import that also has template=', async () => {
        const aliasImport = `<script type="application/jay-headless" contract="./components/card/card.jay-contract" as="feature-card" template="${CARD_TEMPLATE}"></script>`;
        const used = page(aliasImport, `<jay:feature-card><h3>{heading}</h3></jay:feature-card>`);
        const unusedButCardTagPresent = page(
            aliasImport,
            `<jay:card><h3>{heading}</h3></jay:card>`,
        );
        expect({
            used: await unusedTags(used),
            unused: await unusedTags(unusedButCardTagPresent),
        }).toEqual({ used: [], unused: ['feature-card'] });
    });

    it('still warns when the tag appears only in a <style> selector', async () => {
        const content = page(
            CARD_IMPORT + `<style>jay\\:card { display: block; }</style>`,
            `<h1>{title}</h1>`,
        );
        expect(await unusedTags(content)).toEqual(['card']);
    });

    it('never warns about the built-in Error contract import (typing only)', async () => {
        const content = page(
            `<script type="application/jay-headless" plugin="jay-stack" contract="error"></script>`,
            `<h1>{title}</h1>`,
        );
        expect(await unusedTags(content)).toEqual([]);
    });

    it('warns about a region import once its nested region is deleted, and is silent while it is present (V4, hand-written)', async () => {
        const head =
            `<script type="application/jay-headless" contract="./components/card/card.jay-contract" template="${CARD_TEMPLATE}"></script>` +
            WIDGET_IMPORT;
        const filled = page(
            head,
            `<jay:card><div class="card"><h3>{heading}</h3><jay:widget><span>{label}</span></jay:widget></div></jay:card>`,
        );
        const deleted = page(head, `<h1>{title}</h1>`);
        expect({
            filled: await unusedTags(filled),
            deleted: await unusedTags(deleted),
        }).toEqual({ filled: [], deleted: ['card', 'widget'] });
    });
});

describe(`${RULE} — after a real jay-stack sync run (DL#290 V2)`, () => {
    it('keeps the <jay:X> wrapper, so the synced import is not reported', async () => {
        const syncDir = path.resolve(__dirname, './fixtures/validate/region-sync');
        const pageFile = path.join(syncDir, 'page.jay-html');
        const raw = await fsp.readFile(pageFile, 'utf-8');
        const before = await parsePage(raw, syncDir);
        const synced = syncPageContent(raw, syncDir, before, (p) => {
            try {
                return readFileSync(p, 'utf-8');
            } catch {
                return undefined;
            }
        });
        expect(synced.errors).toEqual([]);
        expect(checkUnusedHeadlessImports(await parsePage(synced.content, syncDir))).toEqual([]);
    });
});

describe(`${RULE} — component templates (DL#290 V2)`, () => {
    it('warns about an unused import in a component template under componentsBase', async () => {
        const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'jay-unused-import-'));
        const pagesDir = path.join(root, 'src', 'pages');
        const componentsDir = path.join(root, 'src', 'components');
        await fsp.mkdir(pagesDir, { recursive: true });
        await fsp.mkdir(path.join(componentsDir, 'card'), { recursive: true });
        await fsp.mkdir(path.join(componentsDir, 'badge'), { recursive: true });
        await fsp.writeFile(
            path.join(root, '.jay'),
            `devServer:\n  pagesBase: ${pagesDir}\n  componentsBase: ${componentsDir}\n`,
        );
        await fsp.copyFile(
            path.join(fixturesDir, 'components/card/card.jay-contract'),
            path.join(componentsDir, 'card/card.jay-contract'),
        );
        await fsp.writeFile(
            path.join(componentsDir, 'badge/badge.jay-contract'),
            'name: badge\ntags:\n  - tag: label\n    type: data\n    dataType: string\n',
        );
        await fsp.writeFile(
            path.join(componentsDir, 'badge/badge.jay-html'),
            page(
                `<script type="application/jay-headless" contract="../card/card.jay-contract"></script>`,
                `<span>{label}</span>`,
                'label: string',
            ),
        );
        await fsp.writeFile(
            path.join(pagesDir, 'page.jay-html'),
            page('', `<h1>{title}</h1>`, 'title: string'),
        );

        const result = await validateJayFiles({ path: pagesDir, projectRoot: root });
        const unused = result.warnings.filter((w) => w.message.startsWith(`${RULE}:`));
        expect(unused).toEqual([
            {
                file: path.join('src', 'components', 'badge', 'badge.jay-html'),
                message: expectedWarning('', '../card/card.jay-contract', 'card').message,
            },
        ]);
    });
});
