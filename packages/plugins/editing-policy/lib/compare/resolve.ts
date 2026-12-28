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

/** The rule that governs a change kind. `sync` is always allowed, and a `move` is judged as its two sides. */
export function ruleForKind(kind: ChangeKind): RuleName | undefined {
    if (kind === 'sync' || kind === 'move') return undefined;
    return kind === 'css' ? 'design' : kind;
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

export interface GoverningRule extends ResolvedRule {
    /** The rule that decided: the one asked for, `edit`, or `design` for `content`. */
    rule?: string;
}

/**
 * Like {@link resolveRule}, with the values other rules imply taking part in the cascade: `edit: no`
 * locks everything, and in a `.jay-html` file `design: yes` and
 * `designSystemOnly` include `content: yes` (DL#289 §3). For
 * `formatting`, which is content tags and token styles, `design: no` counts as `content: no` too.
 */
export function resolveGoverningRule(
    compiled: CompiledRule[],
    target: ChangeTarget,
    ruleName: string,
    formatting = false,
): GoverningRule {
    const cands = candidates(compiled, target, [ruleName, 'edit']);
    if (ruleName === 'content' && target.path.endsWith('.jay-html')) {
        cands.push(
            ...candidates(compiled, target, ['design']).flatMap((c) => {
                if (c.value === 'no') return formatting ? [c] : [];
                return [{ ...c, value: 'yes' }];
            }),
        );
    }
    const won = winner(cands);
    if (!won) return {};
    return {
        value: won.value,
        selector: won.rule.selector.raw,
        rule: won.key,
    };
}

/**
 * May `design: yes` add, remove or reorder this marker without `policy` (DL#289 §4)? Only inside a marked
 * part, and only if the policy's own selectors for the marker's name are no way to escape a rule: they
 * restrict nothing when it is removed, and give nothing extra when it is added.
 */
function designAllowsMarker(
    compiled: CompiledRule[],
    change: MarkerTarget,
): ResolvedRule | undefined {
    const { marker, path } = change;
    if (!marker || marker.part.length === 0) return undefined;
    const part: ChangeTarget = {
        path,
        section: marker.part[marker.part.length - 1],
        within: marker.part.slice(0, -1),
    };
    const [atPart, atMarker] = [part, change].map((at) =>
        resolveGoverningRule(compiled, at, 'design'),
    );
    if (atPart.value !== 'yes' || atMarker.value !== 'yes') return undefined;

    const ownDepth = (change.within?.length ?? 0) + 1;
    const own = compiled
        .filter((rule) => selectorDepth(rule.selector, change) === ownDepth)
        .flatMap((rule) => Object.entries(rule.rules))
        .filter(([name]) => name !== 'onViolation');
    const givesMore = ([name, value]: [string, string]) => {
        const around =
            name === 'publish'
                ? (resolveRule(compiled, part, name).value ?? 'direct')
                : (resolveGoverningRule(compiled, part, name).value ?? 'no');
        return rank(name, value) < rank(name, around);
    };
    const escapes = {
        removed: () => own.some(([name, value]) => rank(name, value) > 0),
        added: () => own.some(givesMore),
        reordered: () => false,
    };
    return escapes[marker.action]() ? undefined : atMarker;
}

type MarkerTarget = ChangeTarget & Pick<Change, 'marker'>;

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

    const { value, selector, rule } = resolveGoverningRule(
        compiled,
        change,
        ruleName,
        change.formatting,
    );
    if (change.kind === 'policy' && value !== 'yes') {
        const design = designAllowsMarker(compiled, change);
        if (design) {
            return { allowed: true, ruleId: 'design:yes', selector: design.selector, onViolation };
        }
    }
    if (value === undefined) {
        // fail-closed: no matching selector sets this rule
        return { allowed: false, ruleId: `${ruleName}:unset`, onViolation };
    }
    if (rule === 'edit') {
        return { allowed: false, ruleId: 'edit:no', selector, onViolation };
    }

    if (value === 'yes' || value === 'any') {
        return { allowed: true, ruleId: `${rule}:${value}`, selector, onViolation };
    }
    if (value === 'no') {
        return { allowed: false, ruleId: `${rule}:no`, selector, onViolation };
    }
    // designSystemOnly / from-template: not yet verifiable → conservative review (never below review)
    return {
        allowed: false,
        ruleId: `${ruleName}:${value}`,
        selector,
        onViolation: 'review',
    };
}
