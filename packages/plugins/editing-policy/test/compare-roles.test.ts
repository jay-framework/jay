import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parsePolicy } from '../lib/policy/parse-policy.js';
import { comparePolicy } from '../lib/compare/compare.js';
import { CompareResult, Disposition } from '../lib/compare/types.js';
import { treeFromDir } from '../lib/fs/read-tree.js';

// DL#285 — role sets, the part cascade, attribution, and attempts to get around a lock. Each case is a
// page pair and a policy; `changes.json` lists the changes with their part chains, and `expected.json`
// maps a comma-separated role list to the outcome. The expectations are written by hand.

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'compare-roles');
const cases = fs.readdirSync(dir).sort();

function compareCase(name: string, role: string | string[]): Promise<CompareResult> {
    const [baselineRoot, candidateRoot] = ['baseline', 'candidate'].map((d) =>
        path.join(dir, name, d),
    );
    const policyContent = fs.readFileSync(path.join(dir, name, 'policy.md'), 'utf-8');
    return comparePolicy({
        baseline: treeFromDir(baselineRoot),
        candidate: treeFromDir(candidateRoot),
        role,
        policy: parsePolicy(policyContent),
        policyContent,
        baselineRoot,
        candidateRoot,
    });
}

function outcome(result: CompareResult) {
    return {
        disposition: result.disposition,
        findings: result.findings.map((f) => ({
            severity: f.severity,
            ruleId: f.ruleId,
            at: f.section ? `${f.path}#${f.section}` : f.path,
            role: f.role,
            ...(f.selector && { selector: f.selector }),
        })),
    };
}

function changeList(result: CompareResult): string[] {
    return result.changes.map((c) =>
        c.section ? `${c.kind} #${[...(c.within ?? []), c.section].join('>')}` : c.kind,
    );
}

/** Every non-empty subset. */
function subsets(names: string[]): string[][] {
    return names.reduce<string[][]>(
        (all, name) => [...all, [name], ...all.map((set) => [...set, name])],
        [],
    );
}

describe('comparePolicy — role sets and parts (DL#285)', () => {
    for (const name of cases) {
        const expected = JSON.parse(
            fs.readFileSync(path.join(dir, name, 'expected.json'), 'utf-8'),
        );
        it(`${name}: changes and their parts`, async () => {
            const { changes, result } = {
                changes: JSON.parse(fs.readFileSync(path.join(dir, name, 'changes.json'), 'utf-8')),
                result: await compareCase(name, 'admin'),
            };
            expect(changeList(result)).toEqual(changes);
        });
        for (const roles of Object.keys(expected)) {
            it(`${name} × ${roles}`, async () => {
                expect(outcome(await compareCase(name, roles.split(',')))).toEqual(expected[roles]);
            });
        }
    }

    it('one role as a string and as a one-element array give the same result', async () => {
        expect(await compareCase('union', 'writer')).toEqual(
            await compareCase('union', ['writer']),
        );
    });

    it('adding a role never gives a stricter disposition, and role order does not matter', async () => {
        const order: Disposition[] = ['BLOCK', 'REVIEW', 'PUBLISH'];
        for (const name of cases) {
            const policy = parsePolicy(fs.readFileSync(path.join(dir, name, 'policy.md'), 'utf-8'));
            const names = Object.keys(policy.roles);
            const rank = async (roles: string[]) =>
                order.indexOf((await compareCase(name, roles)).disposition);
            for (const roles of subsets(names)) {
                const before = await rank(roles);
                expect([name, roles, await rank([...roles].reverse())]).toEqual([
                    name,
                    roles,
                    before,
                ]);
                for (const extra of names) {
                    const stricter = (await rank([...roles, extra])) < before;
                    expect([name, roles, extra, stricter]).toEqual([name, roles, extra, false]);
                }
            }
        }
    });
});
