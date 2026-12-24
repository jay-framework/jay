import { ADMIN_ROLE, PolicyFile } from './schema.js';

export class PolicyToolError extends Error {}

/** One role, or all the roles a user holds (DL#285: union semantics). */
export type Roles = string | string[];

/**
 * Role names must be safe to join with commas and short enough to be prefixed (DL#285). Checked by the
 * policy-file validator only.
 */
export const ROLE_NAME_PATTERN = /^[a-z][a-z0-9-]{0,35}$/;

/** Throw unless `role` is `admin` or defined in the policy. */
export function assertKnownRole(policy: PolicyFile, role: string): void {
    if (role === ADMIN_ROLE || Object.keys(policy.roles).includes(role)) return;
    const defined = Object.keys(policy.roles).join(', ') || '(none)';
    throw new PolicyToolError(`Unknown role "${role}". Defined roles: ${defined}`);
}

/**
 * The roles to evaluate: duplicates dropped, `defaultRole` when none is given. One unknown name is an
 * error even when the others are known. A set with `admin` is just `admin`, which has no role rules.
 */
export function resolveRoles(policy: PolicyFile, roles: Roles | undefined): string[] {
    const given = typeof roles === 'string' ? [roles] : (roles ?? []);
    const effective = given.length > 0 ? given : [policy.defaultRole ?? ''];
    if (effective.length === 1 && effective[0] === '') {
        throw new PolicyToolError(
            'No role given and the policy sets no defaultRole; pass --role or set defaultRole',
        );
    }
    const unique = [...new Set(effective)];
    for (const role of unique) assertKnownRole(policy, role);
    return unique.includes(ADMIN_ROLE) ? [ADMIN_ROLE] : unique;
}
