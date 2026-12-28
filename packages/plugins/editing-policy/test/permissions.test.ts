import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { comparePolicy, parsePolicy, permissionMap, permissionsAt } from '../lib/api.js';
import { Tree, treeFromMap } from '../lib/changes/types.js';

// DL#285 — the permission queries. The expectations are written by hand.

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'permissions');
const read = (name: string) => fs.readFileSync(path.join(dir, name), 'utf-8');
const policy = parsePolicy(read('policy.md'));
const page = read('page.jay-html');
const PAGE = 'pages/page.jay-html';

const ROLE_SETS = [
    ['client'],
    ['stylist'],
    ['coder'],
    ['client', 'stylist'],
    ['client', 'coder'],
    ['stylist', 'coder'],
    ['client', 'stylist', 'coder'],
    ['admin'],
];

function singleFileTree(content: string): Tree {
    return { paths: () => [PAGE], has: (p) => p === PAGE, read: () => content };
}

describe('permissionMap', () => {
    const expected: Record<string, unknown> = JSON.parse(read('expected-map.json'));
    for (const roles of Object.keys(expected)) {
        it(`page × ${roles}`, () => {
            const map = permissionMap(policy, roles.split(','), PAGE, page);
            expect(map.map(({ edits, ...rest }) => rest)).toEqual(expected[roles]);
        });
    }

    it('has only the file entry for a file that is not jay-html', () => {
        const map = permissionMap(policy, 'coder', 'src/a.ts', '<p jay-policy="x"></p>');
        expect(map.map((m) => m.parts)).toEqual([[]]);
    });

    it('each entry equals permissionsAt for its parts, for every role set', () => {
        for (const roles of ROLE_SETS) {
            for (const { parts, ...entry } of permissionMap(policy, roles, PAGE, page)) {
                const { decidedBy, ...at } = permissionsAt(policy, roles, PAGE, parts);
                expect(entry).toEqual(at);
            }
        }
    });

    it('role order changes no rule', () => {
        for (const roles of ROLE_SETS) {
            expect(permissionMap(policy, [...roles].reverse(), PAGE, page)).toEqual(
                permissionMap(policy, roles, PAGE, page),
            );
        }
    });
});

describe('permissionsAt', () => {
    const cases: Array<{ roles: string[]; file: string; parts: string[]; expected: unknown }> =
        JSON.parse(read('expected-at.json'));
    for (const { roles, file, parts, expected } of cases) {
        it(`${roles.join(',')} × ${file}#${parts.join('>')}`, () => {
            const { edits, ...rest } = permissionsAt(policy, roles, file, parts);
            expect(rest).toEqual(expected);
        });
    }

    it('without parts answers for the file', () => {
        expect(permissionsAt(policy, 'client', PAGE)).toEqual(
            permissionsAt(policy, ['client'], PAGE, []),
        );
    });
});

describe('edits (DL#289 §10)', () => {
    const editsPolicy = parsePolicy(read('edits/policy.md'));
    const rows: Array<{
        why: string;
        roles: string[];
        file: string;
        parts: string[];
        edits: unknown;
    }> = JSON.parse(read('edits/expected.json'));
    for (const { why, roles, file, parts, edits } of rows) {
        it(why, () => {
            expect(permissionsAt(editsPolicy, roles, file, parts).edits).toEqual(edits);
        });
    }
});

describe('the queries agree with compare', () => {
    for (const roles of ROLE_SETS) {
        it(roles.join(','), async () => {
            for (const { parts, rules } of permissionMap(policy, roles, PAGE, page)) {
                for (const [kind, marker] of [
                    ['content', 'text'],
                    ['design', 'attr'],
                ] as const) {
                    // A conditional value depends on the edit itself.
                    if (rules[kind] === 'designSystemOnly') continue;
                    const text = `${marker}-${parts.join('-') || 'file'}`;
                    const edited = page.replace(new RegExp(`${text}(?=["<])`), 'edited');
                    expect(edited).not.toBe(page);
                    const result = await comparePolicy({
                        baseline: singleFileTree(page),
                        candidate: singleFileTree(edited),
                        role: roles,
                        policy,
                        policyContent: '',
                    });
                    const changed = result.changes.map((c) => [
                        c.kind,
                        [...(c.within ?? []), ...(c.section ? [c.section] : [])],
                    ]);
                    expect(changed).toEqual([[kind, parts]]);
                    expect({ roles, parts, kind, denied: result.findings.length > 0 }).toEqual({
                        roles,
                        parts,
                        kind,
                        denied: rules[kind] === 'no',
                    });
                }
            }
        });
    }
});

describe('publish of a file that is not a page (DL#289, criterion 14)', () => {
    const files = {
        'package.json': ['{"a":1}', '{"a":2}'],
        'yarn.lock': ['1', '2'],
        'a.yaml': ['1', '2'],
    };
    const holds = parsePolicy(read('files-policy.md'));
    for (const [file, [before, after]] of Object.entries(files)) {
        it.each([[['owner']], [['reviewed']], [['reader']], [['reviewed', 'owner']]])(
            `${file} × %s`,
            async (roles) => {
                const tree = (content: string) => treeFromMap({ [file]: content });
                const { disposition, findings } = await comparePolicy({
                    baseline: tree(before),
                    candidate: tree(after),
                    role: roles,
                    policy: holds,
                    policyContent: '',
                });
                const { rules } = permissionsAt(holds, roles, file);
                expect({ code: rules.code, publish: rules.publish }).toEqual({
                    code: findings.length > 0 ? 'no' : 'yes',
                    publish: disposition === 'PUBLISH' ? 'direct' : 'review',
                });
            },
        );
    }
});

describe('publish and onViolation, against compare', () => {
    const read = (name: string) => fs.readFileSync(path.join(dir, 'contract', name), 'utf-8');
    const contract = parsePolicy(read('policy.md'));
    const compareTo = (candidate: string, roles: string[]) =>
        comparePolicy({
            baseline: singleFileTree(read('page.jay-html')),
            candidate: singleFileTree(read(candidate)),
            role: roles,
            policy: contract,
            policyContent: '',
        });

    it('publish counts a marker added in a jay-html file as an edit of that file', async () => {
        const results = [];
        for (const roles of [['writer'], ['writer', 'marker']]) {
            const { disposition } = await compareTo('page-marked.jay-html', roles);
            results.push({
                roles,
                publish: permissionsAt(contract, roles, PAGE).rules.publish,
                disposition,
            });
        }
        expect(results).toEqual([
            { roles: ['writer'], publish: 'direct', disposition: 'REVIEW' },
            { roles: ['writer', 'marker'], publish: 'review', disposition: 'REVIEW' },
        ]);
    });

    it('a conditional value that fails is review, whatever onViolation says', async () => {
        const { rules, onViolation } = permissionsAt(contract, ['guarded'], PAGE);
        const { findings } = await compareTo('page-restyled.jay-html', ['guarded']);
        expect({
            design: rules.design,
            onViolation,
            severities: findings.map((f) => f.severity),
        }).toEqual({ design: 'designSystemOnly', onViolation: 'block', severities: ['review'] });
    });
});
