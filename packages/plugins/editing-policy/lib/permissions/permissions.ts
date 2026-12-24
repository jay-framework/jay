import { ADMIN_ROLE, EDIT_RULES, EditRule, PolicyFile } from '../policy/schema.js';
import { resolveRoles, Roles } from '../policy/roles.js';
import { ChangeTarget } from '../policy/selector.js';
import {
    CompiledRule,
    compileRole,
    ResolvedRule,
    resolveGoverningRule,
    resolveRule,
} from '../compare/resolve.js';
import { editRulesFor } from '../changes/classify.js';
import { partChains } from '../changes/parts.js';

// What may these roles change here? (DL#285 §4). Pure: the caller passes the parsed baseline policy.
// Advice for a UI — `comparePolicy` decides.

/** The rules a query reports. `overrideRoute` is left out: `compare` never enforces it. */
export type Rule = EditRule;

type YesNo = 'yes' | 'no';
export type EffectiveRules = Record<Exclude<Rule, 'design' | 'create'>, YesNo> & {
    design: YesNo | 'designSystemOnly';
    create: YesNo | 'from-template';
    /**
     * `direct` only when every kind of edit allowed here has a role that allows it and publishes
     * directly. A role that allows a kind only conditionally counts only if no role allows it outright:
     * `compare` may still publish a verified edit directly through that role.
     */
    publish: 'direct' | 'review';
};

export interface Permissions {
    rules: EffectiveRules;
    /** The role and selector behind each rule. No key = no selector sets it (denied by default). */
    decidedBy: Partial<Record<Rule, { role: string; selector: string }>>;
    /**
     * What `compare` does with an edit a `no` rule denies. A conditional value (`designSystemOnly`,
     * `from-template`) that fails verification is always `review`.
     */
    onViolation: 'review' | 'block';
}

export interface PartPermissions {
    /** `jay-policy` names, outermost first; `[]` = the file outside any part. */
    parts: string[];
    rules: EffectiveRules;
    /** As {@link Permissions.onViolation}. */
    onViolation: 'review' | 'block';
}

interface CompiledRoleSet {
    isAdmin: boolean;
    roles: Array<{ role: string; compiled: CompiledRule[] }>;
}

function compileRoles(policy: PolicyFile, roles: Roles): CompiledRoleSet {
    const names = resolveRoles(policy, roles);
    const isAdmin = names[0] === ADMIN_ROLE;
    return {
        isAdmin,
        roles: isAdmin
            ? []
            : names.map((role) => ({ role, compiled: compileRole(policy.roles[role]) })),
    };
}

/** yes > a conditional value > no. */
function permissiveness(value: string): number {
    if (value === 'yes') return 2;
    return value === 'no' ? 0 : 1;
}

/** Unset, locked and unknown values are all `no`. */
function effectiveValue(rule: Rule, { value }: ResolvedRule): string {
    if (value === 'yes') return value;
    if (rule === 'design' && value === 'designSystemOnly') return value;
    if (rule === 'create' && value === 'from-template') return value;
    return 'no';
}

const ADMIN_PERMISSIONS = (): Permissions => ({
    rules: {
        ...(Object.fromEntries(EDIT_RULES.map((r) => [r, 'yes'])) as Record<Rule, 'yes'>),
        publish: 'direct',
    },
    decidedBy: Object.fromEntries(
        EDIT_RULES.map((r) => [r, { role: ADMIN_ROLE, selector: '**' }]),
    ) as Permissions['decidedBy'],
    onViolation: 'review',
});

function evaluate(set: CompiledRoleSet, file: string, parts: string[]): Permissions {
    if (set.isAdmin) return ADMIN_PERMISSIONS();

    const target: ChangeTarget = {
        path: file,
        section: parts[parts.length - 1],
        within: parts.slice(0, -1),
    };
    const answers = set.roles.map(({ role, compiled }) => ({
        role,
        compiled,
        direct: resolveRule(compiled, target, 'publish').value !== 'review',
        onViolation: resolveRule(compiled, target, 'onViolation').value ?? 'review',
    }));

    const rules: Partial<Record<Rule, string>> = {};
    const decidedBy: Permissions['decidedBy'] = {};
    const publishesDirectly = new Set<Rule>();
    for (const rule of EDIT_RULES) {
        const perRole = answers.map((a) => {
            const resolved = resolveGoverningRule(a.compiled, target, rule);
            return { ...a, selector: resolved.selector, value: effectiveValue(rule, resolved) };
        });
        const best = Math.max(...perRole.map((p) => permissiveness(p.value)));
        const winners = perRole.filter((p) => permissiveness(p.value) === best);
        rules[rule] = winners[0].value;
        if (winners.some((w) => w.direct)) publishesDirectly.add(rule);
        // Ties: a role that publishes directly, then the caller's order.
        const named = winners.filter((w) => w.selector !== undefined);
        const decider = named.find((w) => w.direct) ?? named[0];
        if (decider) decidedBy[rule] = { role: decider.role, selector: decider.selector! };
    }

    const allowedEdits = (editRulesFor(file) as Rule[]).filter((r) => rules[r] !== 'no');
    const direct = allowedEdits.length > 0 && allowedEdits.every((r) => publishesDirectly.has(r));

    return {
        rules: { ...rules, publish: direct ? 'direct' : 'review' } as EffectiveRules,
        decidedBy,
        onViolation: answers.some((a) => a.onViolation === 'review') ? 'review' : 'block',
    };
}

/**
 * What the roles may change at one place of a file. `parts` are the `jay-policy` names around the
 * element, outermost first (`node.policy` of the inspector); omit it for the rest of the file.
 */
export function permissionsAt(
    policy: PolicyFile,
    roles: Roles,
    file: string,
    parts: string[] = [],
): Permissions {
    return evaluate(compileRoles(policy, roles), file, parts);
}

/** {@link permissionsAt} for the file and for every distinct part in its source, in document order. */
export function permissionMap(
    policy: PolicyFile,
    roles: Roles,
    file: string,
    source: string,
): PartPermissions[] {
    const set = compileRoles(policy, roles);
    const chains = file.endsWith('.jay-html') ? partChains(source) : [[]];
    return chains.map((parts) => {
        const { rules, onViolation } = evaluate(set, file, parts);
        return { parts, rules, onViolation };
    });
}
