import { ADMIN_ROLE, EDIT_RULES, EditRule, PolicyFile, RuleSet } from '../policy/schema.js';
import { assertKnownRole } from '../policy/roles.js';
import { compileRole } from '../compare/resolve.js';

/** The longest description. Fits a 500-character field together with a short prefix (DL#285). */
export const ROLE_DESCRIPTION_MAX = 450;

const VALUE_TEXT: Record<string, string> = {
    yes: 'yes',
    designSystemOnly: 'design-system only',
    'from-template': 'from template only',
    no: 'no',
};

function list(names: string[]): string {
    return names.length === 2 ? names.join(' and ') : names.join(', ');
}

function describeException(selector: string, rules: RuleSet): string | undefined {
    if (rules.edit === 'no') return `${selector} locked`;
    const parts = Object.entries(rules)
        .filter(([rule]) => rule !== 'onViolation')
        .map(([rule, value]) => `${rule}: ${VALUE_TEXT[value] ?? value}`);
    return parts.length > 0 ? `${selector} ${parts.join(', ')}` : undefined;
}

/**
 * A one-line summary of a role, at most {@link ROLE_DESCRIPTION_MAX} characters: the `**` rules grouped
 * by value, then the other selectors as exceptions while they fit. Inheritance between nested parts is
 * not visible in the policy file, so it is not described.
 */
export function describeRole(policy: PolicyFile, role: string): string {
    assertKnownRole(policy, role);
    if (role === ADMIN_ROLE) return 'full access; publish: direct';

    const compiled = compileRole(policy.roles[role]);
    const isBase = (c: (typeof compiled)[number]) =>
        c.selector.pathGlob === '**' && c.selector.section === undefined;
    const base: RuleSet = compiled.find(isBase)?.rules ?? {};

    const valueOf = (rule: EditRule) => {
        // `design` includes `content`, unless it is `no` (DL#289 §3).
        const included = rule === 'content' && (base.design ?? 'no') !== 'no' ? 'yes' : 'no';
        const value = base.edit === 'no' ? 'no' : (base[rule] ?? included);
        return Object.keys(VALUE_TEXT).includes(value) ? value : 'no';
    };
    const clauses = Object.keys(VALUE_TEXT).flatMap((value) => {
        const names = EDIT_RULES.filter((r) => valueOf(r) === value);
        return names.length > 0 ? [`${list(names)}: ${VALUE_TEXT[value]}`] : [];
    });
    if (EDIT_RULES.some((r) => valueOf(r) !== 'no')) {
        clauses.push(`publish: ${base.publish === 'review' ? 'review' : 'direct'}`);
    }

    const exceptions = compiled
        .filter((c) => !isBase(c))
        .map((c) => describeException(c.selector.raw, c.rules))
        .filter((e): e is string => e !== undefined);

    const render = (shown: number) => {
        const left = exceptions.length - shown;
        let text = clauses.join('; ');
        if (shown > 0) text += `; except ${exceptions.slice(0, shown).join(', ')}`;
        if (left > 0)
            text +=
                shown > 0 ? `, and ${left} more` : `; and ${left} exception${left > 1 ? 's' : ''}`;
        return text;
    };
    let shown = exceptions.length;
    while (shown > 0 && render(shown).length > ROLE_DESCRIPTION_MAX) shown--;
    return render(shown);
}
