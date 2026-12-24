import { describe, it, expect } from 'vitest';
import { PolicyToolError, resolveRoles, ROLE_NAME_PATTERN } from '../lib/policy/roles.js';
import type { PolicyFile } from '../lib/policy/schema.js';

function policyWith(roles: string[], defaultRole?: string): PolicyFile {
    return {
        version: 1,
        defaultRole,
        roles: Object.fromEntries(roles.map((r) => [r, []])),
        body: 'x',
    };
}

describe('resolveRoles', () => {
    const policy = policyWith(['client', 'designer'], 'client');

    it('accepts one name or a list, and drops duplicates', () => {
        expect(resolveRoles(policy, 'designer')).toEqual(['designer']);
        expect(resolveRoles(policy, ['designer', 'client', 'designer'])).toEqual([
            'designer',
            'client',
        ]);
    });

    it('uses defaultRole for no role', () => {
        expect(resolveRoles(policy, undefined)).toEqual(['client']);
        expect(resolveRoles(policy, [])).toEqual(['client']);
        expect(() => resolveRoles(policyWith(['client']), [])).toThrow(PolicyToolError);
    });

    it('reduces a set with admin to admin', () => {
        expect(resolveRoles(policy, ['client', 'admin'])).toEqual(['admin']);
    });

    it.each([['ghost'], ['constructor'], ['']])('rejects unknown role "%s" in a set', (role) => {
        expect(() => resolveRoles(policy, ['client', role])).toThrow(PolicyToolError);
        expect(() => resolveRoles(policy, ['admin', role])).toThrow(PolicyToolError);
    });
});

describe('ROLE_NAME_PATTERN', () => {
    it.each([
        ['client', true],
        ['a'.repeat(36), true],
        ['a'.repeat(37), false],
        ['client-2', true],
        ['2-client', false],
        ['Client', false],
        ['a,b', false],
        ['', false],
    ])('%s → %s', (name, valid) => {
        expect(ROLE_NAME_PATTERN.test(name)).toBe(valid);
    });
});
