import { ADMIN_ROLE, EDIT_RULES, EditRule, PolicyFile } from '../policy/schema.js';
import { resolveRoles, Roles } from '../policy/roles.js';
import { ChangeTarget } from '../policy/selector.js';
import {
    CompiledRule,
    compileRole,
    decide,
    ResolvedRule,
    resolveGoverningRule,
    resolveRule,
} from '../compare/resolve.js';
import { Change } from '../changes/types.js';
import { editRulesFor } from '../policy/file-types.js';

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
    edits: Edits;
}

/** `denied`: `compare` reports a finding, whose severity is {@link Permissions.onViolation}. */
export type EditResult = 'publish' | 'review' | 'denied';

/**
 * What each kind of edit leads to at this place, by the best of the roles (DL#291 §10). One edit can be of
 * several kinds, and a whole publish follows its strictest change.
 */
export interface Edits {
    /** Text, images, media and link addresses. */
    content: EditResult;
    /** Content tags such as `<strong>` or `<li>`, and text styles from the design tokens. */
    contentTags: EditResult;
    /** Adding regions of the design system as they are. */
    designSystem: EditResult;
    /** Any other design change. With `designSystemOnly` it is `denied`, and always goes to review. */
    design: EditResult;
    /**
     * Adding, removing or moving the innermost part itself, whichever is strictest. It covers the mark
     * only: the element also counts as a change of the part around it. Absent outside any part.
     */
    changePart?: EditResult;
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

const adminPermissions = (inPart: boolean): Permissions => ({
    rules: {
        ...(Object.fromEntries(EDIT_RULES.map((r) => [r, 'yes'])) as Record<Rule, 'yes'>),
        publish: 'direct',
    },
    decidedBy: Object.fromEntries(
        EDIT_RULES.map((r) => [r, { role: ADMIN_ROLE, selector: '**' }]),
    ) as Permissions['decidedBy'],
    onViolation: 'review',
    edits: {
        content: 'publish',
        contentTags: 'publish',
        designSystem: 'publish',
        design: 'publish',
        ...(inPart && { changePart: 'publish' as const }),
    },
});

/** What `compare` does with one change, by the best of the roles. */
function editResult(set: CompiledRoleSet, change: Change, conditional = false): EditResult {
    if (!(editRulesFor(change.path) as string[]).includes(change.kind)) return 'denied';
    const publishes = set.roles
        .filter(({ compiled }) => {
            const { allowed, ruleId } = decide(compiled, change);
            return allowed || (conditional && ruleId === 'design:designSystemOnly');
        })
        .map(({ compiled }) => resolveRule(compiled, change, 'publish').value !== 'review');
    if (publishes.length === 0) return 'denied';
    return publishes.some((direct) => direct) ? 'publish' : 'review';
}

function editsAt(set: CompiledRoleSet, target: ChangeTarget): Edits {
    const change = (kind: Change['kind'], more?: Partial<Change>): Change => ({
        ...target,
        kind,
        ...more,
        summary: '',
    });
    const strictest = (results: EditResult[]) =>
        (['denied', 'review', 'publish'] as const).find((r) => results.includes(r))!;
    const markers = (['added', 'removed'] as const).map((action) =>
        change('policy', { marker: { action, part: target.within ?? [] } }),
    );
    return {
        content: editResult(set, change('content')),
        contentTags: editResult(set, change('content', { formatting: true })),
        // A stylesheet has no regions.
        designSystem: editResult(set, change('design'), target.path.endsWith('.jay-html')),
        design: editResult(set, change('design')),
        ...(target.section !== undefined && {
            changePart: strictest(markers.map((m) => editResult(set, m))),
        }),
    };
}

function evaluate(set: CompiledRoleSet, file: string, parts: string[]): Permissions {
    if (set.isAdmin) return adminPermissions(parts.length > 0);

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
        edits: editsAt(set, target),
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
