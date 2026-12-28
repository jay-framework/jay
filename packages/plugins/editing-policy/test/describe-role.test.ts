import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describeRole, parsePolicy, PolicyToolError, ROLE_DESCRIPTION_MAX } from '../lib/api.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const load = (file: string) => parsePolicy(fs.readFileSync(path.join(fixtures, file), 'utf-8'));
const main = load('compare/policies/main.md');
const big = load('permissions/big.md');

describe('describeRole (DL#285 §7)', () => {
    it.each([
        [
            'designer',
            'content, design, create, policy: yes; code and delete: no; publish: direct; except jay-policy.md policy: no',
        ],
        [
            'client',
            'content: yes; design: design-system only; create: from template only; code, delete, policy: no; publish: review; except src/components/templates/** locked, src/pages/legal/** locked',
        ],
        ['admin', 'full access; publish: direct'],
    ])('%s', (role, expected) => {
        expect(describeRole(main, role)).toBe(expected);
    });

    it('counts the exceptions that do not fit and never cuts one', () => {
        const text = describeRole(big, 'big');
        expect(text.length).toBeLessThanOrEqual(ROLE_DESCRIPTION_MAX);
        const shown = text.match(/section-\d\d\/with-a-long-folder-name\/\*\* locked/g)!.length;
        expect(text.match(/, and (\d+) more$/)?.[1]).toBe(String(40 - shown));
    });

    it('says how many exceptions there are when none fits', () => {
        expect(describeRole(big, 'huge')).toBe(
            'content: yes; design, create, code, delete, policy: no; publish: direct; and 1 exception',
        );
    });

    it.each(['empty', 'locked'])('leaves out publish when nothing is allowed: %s', (role) => {
        expect(describeRole(big, role)).toBe('content, design, create, code, delete, policy: no');
    });

    it('lists content where design includes it, unless content is closed', () => {
        const policy = parsePolicy(
            fs.readFileSync(
                path.join(fixtures, 'compare-roles/design-includes-text/policy.md'),
                'utf-8',
            ),
        );
        expect(Object.keys(policy.roles).map((r) => describeRole(policy, r))).toEqual([
            'content and design: yes; create, code, delete, policy: no; publish: direct',
            'design: yes; content, create, code, delete, policy: no; publish: direct',
            'content, design, create, code, delete, policy: no; except src/pages/** design: yes',
            'content: yes; design: design-system only; create, code, delete, policy: no; publish: direct',
        ]);
    });

    it('rejects an unknown role', () => {
        expect(() => describeRole(main, 'ghost')).toThrow(PolicyToolError);
    });
});
