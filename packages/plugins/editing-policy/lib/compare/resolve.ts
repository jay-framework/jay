import {
    ParsedSelector,
    ChangeTarget,
    parseSelector,
    selectorDepth,
    selectorSpecificity,
    compareSpecificity,
} from '../policy/selector.js';
import { RoleSelectorRule, RuleName } from '../policy/schema.js';
import { Change, ChangeKind } from '../changes/types.js';

export interface CompiledRule {
    selector: ParsedSelector;
    rules: Record<string, string>;
    spec: number[];
}

/** Compile a role's entries into matchable rules (skips entries with no selector). */
export function compileRole(entries: RoleSelectorRule[]): CompiledRule[] {
    return entries
        .filter((e) => typeof e.selector === 'string' && e.selector.trim() !== '')
        .map((e) => {
            const selector = parseSelector(e.selector);
            return {
                selector,
                rules: e.rules as Record<string, string>,
                spec: selectorSpecificity(selector),
            };
        });
}

/** The rule that governs a change kind. `sync` is always allowed, so it has no rule. */
export function ruleForKind(kind: ChangeKind): RuleName | undefined {
    switch (kind) {
        case 'content':
            return 'content';
        case 'design':
            return 'design';
        case 'css':
            return 'css';
        case 'code':
            return 'code';
        case 'dependency':
            return 'dependencies';
        case 'config':
            return 'config';
        case 'create':
            return 'create';
        case 'delete':
            return 'delete';
        case 'rename':
            return 'rename';
        case 'policy':
            return 'policy';
        case 'sync':
            return undefined;
        default:
            return undefined;
    }
}

/** Strictness rank — higher is more restrictive. Breaks specificity ties ("stricter value wins"). */
function rank(rule: string, value: string): number {
    if (rule === 'edit') return 3;
    if (value === 'no' || value === 'block') return 3;
    if (value === 'designSystemOnly' || value === 'from-template' || value === 'review') return 2;
    if (value === 'yes' || value === 'any' || value === 'direct') return 0;
    return 1;
}

interface Candidate {
    rule: CompiledRule;
    /** How far in the matched part is (DL#285): 0 = the file, higher = nearer to the location. */
    depth: number;
    key: string;
    value: string;
}

/** The cascade (DL#285 §2): nearest part first, then specificity, then the stricter value. */
function winner(cands: Candidate[]): Candidate | undefined {
    let best: Candidate | undefined;
    for (const c of cands) {
        if (!best) {
            best = c;
            continue;
        }
        const s = c.depth - best.depth || compareSpecificity(c.rule.spec, best.rule.spec);
        if (s > 0 || (s === 0 && rank(c.key, c.value) > rank(best.key, best.value))) best = c;
    }
    return best;
}

function candidates(compiled: CompiledRule[], target: ChangeTarget, keys: string[]): Candidate[] {
    const cands: Candidate[] = [];
    for (const rule of compiled) {
        const depth = selectorDepth(rule.selector, target);
        if (depth === undefined) continue;
        for (const key of keys) {
            if (key in rule.rules) cands.push({ rule, depth, key, value: rule.rules[key] });
        }
    }
    return cands;
}

export interface ResolvedRule {
    value?: string;
    selector?: string;
}

/** Resolve a single rule's effective value for a location. */
export function resolveRule(
    compiled: CompiledRule[],
    target: ChangeTarget,
    ruleName: string,
): ResolvedRule {
    const won = winner(candidates(compiled, target, [ruleName]));
    return won ? { value: won.value, selector: won.rule.selector.raw } : {};
}

/** Like {@link resolveRule}, with `edit: no` taking part as a value of the rule (it locks everything). */
export function resolveGoverningRule(
    compiled: CompiledRule[],
    target: ChangeTarget,
    ruleName: string,
): ResolvedRule & { locked?: boolean } {
    const won = winner(candidates(compiled, target, [ruleName, 'edit']));
    if (!won) return {};
    return {
        value: won.value,
        selector: won.rule.selector.raw,
        ...(won.key === 'edit' && { locked: true }),
    };
}

export interface Decision {
    allowed: boolean;
    /** The rule id that decided (e.g. `content`, `edit`, `create:from-template`, `unset`). */
    ruleId: string;
    selector?: string;
    /** For a violation: 'block' or 'review' (from onViolation). */
    onViolation: 'block' | 'review';
}

/**
 * Decide whether a change is allowed for a role (DL#231 §6.1 Resolution). Factors `edit: no` (locks
 * the selector for any change) alongside the governing rule; fail-closed when no selector speaks.
 * `designSystemOnly` / `create: from-template` are not yet verifiable here (token/region analysis is a
 * follow-up), so they resolve to a (non-blocking) review — the DL's "ambiguous → stricter" default.
 */
export function decide(compiled: CompiledRule[], change: Change): Decision {
    const onViolation =
        (resolveRule(compiled, change, 'onViolation').value as 'block' | 'review') ?? 'review';

    if (change.kind === 'sync') {
        return { allowed: true, ruleId: 'sync', onViolation };
    }

    const ruleName = ruleForKind(change.kind);
    if (!ruleName) return { allowed: true, ruleId: change.kind, onViolation };

    const { value, selector, locked } = resolveGoverningRule(compiled, change, ruleName);
    if (value === undefined) {
        // fail-closed: no matching selector sets this rule
        return { allowed: false, ruleId: `${ruleName}:unset`, onViolation };
    }
    if (locked) {
        return { allowed: false, ruleId: 'edit:no', selector, onViolation };
    }

    if (value === 'yes' || value === 'any') {
        return { allowed: true, ruleId: `${ruleName}:${value}`, selector, onViolation };
    }
    if (value === 'no') {
        return { allowed: false, ruleId: `${ruleName}:no`, selector, onViolation };
    }
    // designSystemOnly / from-template: not yet verifiable → conservative review (never below review)
    return {
        allowed: false,
        ruleId: `${ruleName}:${value}`,
        selector,
        onViolation: 'review',
    };
}
