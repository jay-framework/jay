import { createHash } from 'crypto';
import { findDesignMd } from '@jay-framework/design-system-validator/design-tokens';
import { ADMIN_ROLE, DEFAULT_TEMPLATES_GLOB, PolicyFile } from '../policy/schema.js';
import { PolicyToolError, resolveRoles, Roles } from '../policy/roles.js';
import { classifyChanges } from '../changes/classify.js';
import { Change, Tree } from '../changes/types.js';
import { CompareResult, Disposition, Finding } from './types.js';
import { CompiledRule, compileRole, decide, Decision, resolveRule } from './resolve.js';
import { designDiff, parsePage, ParsedPage, partInstances } from '../semantic/regions.js';
import {
    verifyDesignSystemOnly,
    verifyFromTemplate,
    verifySync,
    Verdict,
} from '../semantic/verify.js';

export { PolicyToolError };

export interface ComparePolicyInput {
    baseline: Tree;
    candidate: Tree;
    /** The role, or all roles the user holds (union, DL#285). Default: `policy.defaultRole`. */
    role?: Roles;
    policy: PolicyFile;
    /** Raw policy text, for the stable policy hash. */
    policyContent: string;
    /** Whether the caller ran `jay-stack validate` on the candidate (satisfies correctness.validate). */
    validated?: boolean;
    /**
     * On-disk roots of the two trees (DL#233). When present, the semantic verifiers (designSystemOnly
     * / from-template / sync) run and may upgrade a conservative `review` to allowed. Absent (e.g.
     * in-memory callers) → verifiers are skipped and the conservative DL#231 behavior stands.
     */
    baselineRoot?: string;
    candidateRoot?: string;
}

function sha256(text: string): string {
    return createHash('sha256').update(text).digest('hex');
}

function where(change: Change): string {
    return change.section ? `${change.path}#${change.section}` : change.path;
}

function makeFinding(id: number, change: Change, decision: Decision, role: string): Finding {
    const loc = where(change);
    let message: string;
    let suggestion: string | undefined;

    if (decision.ruleId === 'edit:no') {
        message = `${change.kind} change on ${loc}, but that part is locked (edit: no)`;
        suggestion = 'Revert the change, or request an edit from a role that owns this part';
    } else if (decision.ruleId.endsWith(':unset')) {
        message = `${change.kind} change on ${loc} has no matching rule for role "${role}" (denied by default)`;
        suggestion = `Add a rule for "${change.kind}" to a selector that matches ${loc}, or revert the change`;
    } else if (decision.ruleId.endsWith(':designSystemOnly')) {
        message = `design change on ${loc} must use only design-system tokens and elements; this cannot be auto-verified`;
        suggestion = 'Use design-system tokens/elements only, or request review from the designer';
    } else if (decision.ruleId.endsWith(':from-template')) {
        message = `new ${change.path} must be built from a template; this cannot be auto-verified`;
        suggestion = 'Build the page/section from a template region (template=), or request review';
    } else {
        message = `${change.kind} change on ${loc} is not allowed (rule ${decision.ruleId})`;
        suggestion = `Revert the change, or request review from a role that allows "${change.kind}"`;
    }

    return {
        id: `rule-${id}`,
        source: 'rule',
        severity: decision.onViolation,
        ruleId: decision.ruleId,
        selector: decision.selector,
        path: change.path,
        section: change.section,
        lines: change.lines,
        message,
        suggestion,
        role,
    };
}

function designSystemOnlyMessage(loc: string, verdict: Verdict): FindingText {
    if (verdict === 'fail') {
        return {
            message: `design change on ${loc} is not design-system-only — it re-themes or restructures a pre-existing element, or uses a non-token value`,
            suggestion:
                'Add design-system elements/tokens instead of editing existing elements, or request review from the designer',
        };
    }
    return {
        message: `design change on ${loc} could not be confirmed as design-system-only (no DESIGN.md, or it uses class names that can't be checked)`,
        suggestion:
            'Add a DESIGN.md with the design tokens and use token values, or request review from the designer',
    };
}

function fromTemplateMessage(path: string, verdict: Verdict): FindingText {
    if (verdict === 'fail') {
        return {
            message: `new ${path} is not built from a template`,
            suggestion:
                'Build the page/section from a template region (import one with template= and flatten it via `jay-stack sync`), or request review',
        };
    }
    return {
        message: `new ${path} could not be confirmed as built from a template`,
        suggestion: 'Ensure the new page flattens a template region (template=), or request review',
    };
}

const SEVERITY_RANK: Record<Finding['severity'], number> = { block: 0, review: 1, info: 2 };

function dispositionFrom(findings: Finding[], publishReview: boolean): Disposition {
    if (findings.some((f) => f.severity === 'block')) return 'BLOCK';
    if (publishReview || findings.some((f) => f.severity === 'review')) return 'REVIEW';
    return 'PUBLISH';
}

/** One role's answer for one change. */
interface RoleDecision {
    role: string;
    decision: Decision;
    publishesDirectly: boolean;
}

/** Closeness to allowing the change: a conditional value, then an explicit `no`, then unset. */
function denialRank(d: Decision): number {
    if (isVerifiable(d)) return 0;
    return d.ruleId.endsWith(':unset') ? 2 : 1;
}

function isVerifiable(d: Decision): boolean {
    return d.ruleId.endsWith(':designSystemOnly') || d.ruleId.endsWith(':from-template');
}

/**
 * Compare a baseline and candidate tree under one or more roles (DL#231 §6.3, DL#233 semantic
 * verification, DL#285 role sets). A change passes if any role allows it, and publishes directly if any
 * role that allows it does. Pure: no git, install, or network (the verifiers read jay-html/templates/
 * DESIGN.md from the two directories). Throws {@link PolicyToolError} for an unknown role or when
 * neither a role nor `defaultRole` is set.
 */
export async function comparePolicy(input: ComparePolicyInput): Promise<CompareResult> {
    const { baseline, candidate, policy, policyContent, validated } = input;
    const roles = resolveRoles(policy, input.role);

    const policyHash = sha256(policyContent);
    const changes = classifyChanges(baseline, candidate);

    const findings: Finding[] = [];
    let publishReview = false;
    let id = 0;

    if (roles[0] !== ADMIN_ROLE) {
        const compiledRoles = roles.map((role) => ({
            role,
            compiled: compileRole(policy.roles[role]),
        }));
        const verify = createVerifier(input);
        for (const change of changes) {
            const verdict = await judgeChange(change, compiledRoles, verify);
            if (verdict.initiallyDenied) id++;
            if (verdict.denied) {
                const { decision, role, message } = verdict.denied;
                const finding = makeFinding(id - 1, change, decision, role);
                findings.push(message ? { ...finding, ...message } : finding);
            } else if (!verdict.direct) {
                publishReview = true;
            }
        }
    }

    if (policy.correctness?.validate && !validated) {
        findings.push({
            id: `validate-${id++}`,
            source: 'validate',
            severity: 'review',
            ruleId: 'correctness.validate',
            message:
                'Candidate was not validated (correctness.validate is on and no validation result was provided)',
            suggestion: 'Run `jay-stack validate` on the candidate and pass --validated',
            role: roles.join(', '),
        });
    }

    const disposition = dispositionFrom(findings, publishReview);
    findings.sort(
        (a, b) =>
            SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
            (a.path ?? '').localeCompare(b.path ?? '') ||
            a.ruleId.localeCompare(b.ruleId),
    );

    return { disposition, findings, changes, policyHash };
}

interface ChangeVerdict {
    /** No role allowed the change before semantic verification. */
    initiallyDenied: boolean;
    /** Some role that allows the change publishes it directly. */
    direct: boolean;
    /** Set when no role allows the change. */
    denied?: { decision: Decision; role: string; message?: FindingText };
}

/** Each role decides (and is verified) by itself; only then are the answers combined (DL#285 §2). */
async function judgeChange(
    change: Change,
    roles: Array<{ role: string; compiled: CompiledRule[] }>,
    verify: Verifier,
): Promise<ChangeVerdict> {
    const decisions: RoleDecision[] = roles.map(({ role, compiled }) => ({
        role,
        decision: decide(compiled, change),
        // An unset `publish` is direct (DL#285 Q3).
        publishesDirectly: resolveRule(compiled, change, 'publish').value !== 'review',
    }));
    const allowing = decisions.filter((d) => d.decision.allowed);
    const denying = decisions.filter((d) => !d.decision.allowed);
    const initiallyDenied = allowing.length === 0;

    // DL#233 — a denial that can be verified may still turn into an allowing role. Not needed once some
    // role already allows the change and publishes it directly.
    const messages = new Map<RoleDecision, FindingText>();
    for (const d of denying) {
        if (allowing.some((a) => a.publishesDirectly)) break;
        const { proven, message } = await verify(change, d.decision);
        if (proven) allowing.push(d);
        else if (message) messages.set(d, message);
    }

    if (allowing.length > 0) {
        return { initiallyDenied, direct: allowing.some((a) => a.publishesDirectly) };
    }

    const closest = denying.reduce((best, d) =>
        denialRank(d.decision) < denialRank(best.decision) ? d : best,
    );
    // Across roles the most permissive `onViolation` wins: block < review (DL#285 Q2).
    const onViolation = denying.some((d) => d.decision.onViolation === 'review')
        ? 'review'
        : 'block';
    return {
        initiallyDenied,
        direct: false,
        denied: {
            decision: { ...closest.decision, onViolation },
            role: closest.role,
            message: messages.get(closest),
        },
    };
}

interface FindingText {
    message: string;
    suggestion: string;
}

type Verifier = (
    change: Change,
    decision: Decision,
) => Promise<{ proven: boolean; message?: FindingText }>;

/**
 * DL#233: turn a conservative denial into allowed when it is provable (sync / designSystemOnly /
 * from-template), and otherwise say what the check found. Needs the on-disk roots — absent → nothing is
 * proven (DL#231 conservative behavior stands).
 */
function createVerifier(input: ComparePolicyInput): Verifier {
    const { baseline, candidate, baselineRoot, candidateRoot, policy } = input;
    if (!candidateRoot) return async () => ({ proven: false });

    const templatesGlobs =
        policy.templates && policy.templates.length > 0
            ? policy.templates
            : [DEFAULT_TEMPLATES_GLOB];

    const pageCache = new Map<string, ParsedPage | null>();
    const parseCached = async (
        side: 'base' | 'cand',
        root: string | undefined,
        tree: Tree,
        p: string,
    ): Promise<ParsedPage | null> => {
        if (!root) return null;
        const key = `${side}:${p}`;
        if (!pageCache.has(key)) {
            let content: string | undefined;
            try {
                content = tree.read(p);
            } catch {
                content = undefined;
            }
            pageCache.set(key, content === undefined ? null : await parsePage(content, p, root));
        }
        return pageCache.get(key) ?? null;
    };

    return async (change, decision) => {
        const { path } = change;

        if (path.endsWith('.jay-html') && decision.ruleId.startsWith('design:')) {
            const base = await parseCached('base', baselineRoot, baseline, path);
            const cand = await parseCached('cand', candidateRoot, candidate, path);
            if (!base || !cand) return { proven: false };
            const chain = change.section ? [...(change.within ?? []), change.section] : [];
            const instances = partInstances(base, cand, chain);

            // sync — a re-flatten of a marked region beats any design-rule finding (DL#231 Q10)
            if (
                change.section &&
                (await verifySync(cand, instances.base, instances.cand, candidateRoot))
            )
                return { proven: true };

            // designSystemOnly — additive + token-only
            if (decision.ruleId.endsWith(':designSystemOnly')) {
                const tokens = findDesignMd(path, candidateRoot)?.tokens;
                const verdict = verifyDesignSystemOnly(
                    designDiff(instances.base, instances.cand),
                    tokens,
                );
                return verdict === 'pass'
                    ? { proven: true }
                    : { proven: false, message: designSystemOnlyMessage(where(change), verdict) };
            }
        }

        // create: from-template
        if (decision.ruleId.endsWith(':from-template')) {
            const cand = await parseCached('cand', candidateRoot, candidate, path);
            if (cand) {
                const verdict = verifyFromTemplate(cand, templatesGlobs);
                return verdict === 'pass'
                    ? { proven: true }
                    : { proven: false, message: fromTemplateMessage(path, verdict) };
            }
        }
        return { proven: false };
    };
}
