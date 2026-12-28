import { describe, it, expect } from 'vitest';
import path from 'path';
import { validateJayFiles, type ValidationWarning } from '../lib/validate';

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
