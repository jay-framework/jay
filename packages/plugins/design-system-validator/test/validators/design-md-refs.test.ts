import { describe, it, expect } from 'vitest';
import path from 'path';
import { validateDesignMdRefs } from '../../lib/tools';

/** DL#271 — broken `{refs}` and unparseable frontmatter, once per DESIGN.md. */
const projectRoot = path.resolve(__dirname, '../fixtures/design-md-refs');

describe('design-md-refs project validator', () => {
    it('reports unknown, cyclic and group references, and an invalid frontmatter', async () => {
        const findings = await validateDesignMdRefs({ projectRoot });
        expect(findings.map((finding) => [finding.file, finding.message])).toEqual([
            [
                'DESIGN.md',
                'DS-REF-BROKEN: colors.loop-a uses {colors.loop-b}, which is part of a reference cycle',
            ],
            [
                'DESIGN.md',
                'DS-REF-BROKEN: colors.loop-b uses {colors.loop-a}, which is part of a reference cycle',
            ],
            [
                'DESIGN.md',
                'DS-REF-BROKEN: colors.missing uses {colors.nope}, which points to no token',
            ],
            [
                'DESIGN.md',
                'DS-REF-BROKEN: colors.whole-group uses {colors.surface}, which points to a group or composite token (only components may reference composite tokens)',
            ],
            [
                'src/pages/broken/DESIGN.md',
                expect.stringMatching(
                    /^DS-DESIGN-MD-INVALID: the frontmatter is not valid YAML \(/,
                ),
            ],
        ]);
        expect(findings.every((finding) => finding.severity === 'error')).toBe(true);
    });

    it('reports nothing for a DESIGN.md whose references all resolve', async () => {
        const clean = path.resolve(__dirname, '../fixtures/basic');
        expect(await validateDesignMdRefs({ projectRoot: clean })).toEqual([]);
    });
});
